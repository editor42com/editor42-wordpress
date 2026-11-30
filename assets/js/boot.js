/**
 * Mounts Editor42 on every editor core rendered for us.
 *
 * Core prints the classic markup with its own TinyMCE turned off (see
 * includes/editor.php); this file loads the bundled engine, adds the
 * Visual/Text tabs and converts content at the boundary. Every editor opens
 * on Visual. The engine script is injected after DOMContentLoaded: core's
 * editor.js only touches window.tinymce when it exists at ready time, and
 * its tab wiring targets APIs the engine does not have.
 */
( function () {
	'use strict';

	var settings = window.editor42wpSettings || { editors: {}, config: {}, strings: {} };
	var enginePromises = new WeakMap();
	var booted = [];

	// Every instance this file booted, by id. The block editor puts its canvas
	// in an iframe, and a block boots the engine in that document, so an id is
	// not always found through this page's own window.editor42.
	var instances = {};

	function getInstance( id ) {
		var ed = instances[ id ];
		return ed && ! ed.removed ? ed : null;
	}

	function allInstances() {
		return Object.keys( instances ).map( getInstance ).filter( Boolean );
	}

	function forgetInstance( id ) {
		delete instances[ id ];
	}

	function textmod() {
		return window.editor42Text;
	}

	function capmod() {
		return window.editor42Captions;
	}

	function viewsmod() {
		return window.editor42Views;
	}

	function mediamod() {
		return window.editor42Media;
	}

	// Block delimiters, the comments the block editor wraps every block in. Blocks
	// copied in the block editor carry them on the clipboard.
	var BLOCK_DELIMITER = /<!--\s+\/?wp:[a-z][a-z0-9_-]*(?:\/[a-z][a-z0-9_-]*)?\s+(?:\{[\s\S]*?\}\s+)?\/?-->\n?/g;

	function stripBlockDelimiters( html ) {
		return html && html.indexOf( 'wp:' ) !== -1 ? html.replace( BLOCK_DELIMITER, '' ) : html || '';
	}

	// HTML pasted from another page can carry <script> and <style> blocks that
	// nobody sees. The editor keeps neither (editor.php); here they go before
	// the paste is even read.
	function stripPastedCode( html ) {
		var tpl;

		if ( ! html || ! /<(script|style)\b/i.test( html ) ) {
			return html;
		}
		tpl = document.createElement( 'template' );
		tpl.innerHTML = html;
		Array.prototype.forEach.call( tpl.content.querySelectorAll( 'script, style' ), function ( el ) {
			el.parentNode.removeChild( el );
		} );
		return tpl.innerHTML;
	}

	// Marks on text the editor loads, as opposed to text pasted into it: the
	// empty paragraphs it really has (blank ones the parse makes up go, see the
	// paragraph filter in setup) and its data: pictures (they stay inline).
	function markLoaded( html ) {
		return html
			.replace( /<p\b(?![^>]*\sdata-editor42-spacer)([^>]*)>((?:&nbsp;|&#160;|<br\s*\/?>|\s)*)<\/p>/gi, '<p data-editor42-spacer="1"$1>$2</p>' )
			.replace( /<img\b(?=[^>]*\ssrc=["']?data:)(?![^>]*\sdata-editor42-inline)/gi, '<img data-editor42-inline="1"' );
	}

	// A parsed paragraph with nothing but white space and line breaks in it.
	function isBlank( node ) {
		var child;

		for ( child = node.firstChild; child; child = child.next ) {
			if ( 3 === child.type ? /\S/.test( child.value || '' ) : 'br' !== child.name ) {
				return false;
			}
		}
		return true;
	}

	// A post that already has blocks, opened here from the block editor, keeps
	// its delimiters: they are its structure. Everywhere else they are noise. In
	// the Editor42 block they would parse as inner blocks it never saves, and one
	// of them in a loose classic post switches wpautop off for the whole page.
	function keepsBlocks( opts ) {
		return ! opts.wpautop && ! opts.block;
	}

	// Storage form to editor form: views first (their lines become blocks),
	// then paragraphs, then captions. A [caption] line is inline text to
	// autop, the way it is to wpautop on the site, so it gets a paragraph of
	// its own that the figure then takes over. Built before autop, the figure
	// is a block whose image gets a stray paragraph tag wrapped around it.
	function toEditorContent( raw, opts ) {
		var html = viewsmod().toEditor( raw );
		if ( keepsBlocks( opts ) ) {
			// The line breaks around block comments are formatting. Left in, the
			// engine wraps each of them in an empty paragraph of its own, and
			// those would come back as extra blocks.
			html = html.replace( /-->\s+(?=<)/g, '-->' ).replace( />\s+(?=<!--)/g, '>' );
		}
		if ( opts.wpautop ) {
			html = textmod().autop( html );
		}
		html = capmod().toEditor( html );
		if ( opts.wpautop ) {
			html = html.replace( /<p>\s*(<figure\b[\s\S]*?<\/figure>)\s*<\/p>/g, '$1' );
		}
		return html;
	}

	// Editor form to storage form, the exact inverse. Editor-internal shadow
	// attributes never belong in storage, whichever spelling produced them.
	function toStorageContent( html, opts ) {
		var out = viewsmod().toStorage( html, !! opts.wpautop );
		out = capmod().toLoose( out, keepsBlocks( opts ) );
		out = out.replace( / data-(?:mce|editor42)-[a-z-]+="[^"]*"/g, '' );
		// An empty block comes out padded with a bare no-break space, and removep
		// deletes a paragraph holding only that. The classic editor wrote the
		// entity, which survives: the empty lines people space their posts with.
		out = out.replace( /(<(p|h[1-6]|div|td|th|li|pre|address|caption|summary)(?:\s[^>]*)?>)\u00a0(<\/\2>)/gi, '$1&nbsp;$3' );
		if ( keepsBlocks( opts ) ) {
			// Block comments laid out the way the block editor writes them: one
			// line break inside a block, a blank line between blocks.
			return out
				.replace( /(<!-- wp:[^>]*?[^\/]-->)\s+/g, '$1\n' )
				.replace( /\s+(<!-- \/wp:)/g, '\n$1' )
				.replace( /-->\s*<!-- wp:/g, '-->\n\n<!-- wp:' );
		}
		out = stripBlockDelimiters( out );
		return opts.wpautop ? textmod().removep( out ) : out;
	}

	// Core admin scripts drive the editor through the classic TinyMCE command
	// names (media insert is execCommand mceInsertContent). The engine renamed
	// its commands, these aliases bridge the gap, and content coming in through
	// them passes the caption boundary too.
	function aliasCommands( ed ) {
		ed.addCommand( 'mceInsertContent', function ( ui, value ) {
			var html = viewsmod().toEditor( capmod().toEditor( String( value ) ) );
			ed.execCommand( 'editor42InsertContent', ui, html );
			viewsmod().render( ed );
		} );
		ed.addCommand( 'mceReplaceContent', function ( ui, value ) {
			ed.execCommand( 'editor42ReplaceContent', ui, capmod().toEditor( String( value ) ) );
		} );
		ed.addCommand( 'mceFocus', function () {
			ed.focus();
		} );
		ed.addCommand( 'mceInsertLink', function ( ui, value ) {
			ed.execCommand( 'editor42InsertLink', ui, value );
		} );
	}

	// The WordPress link dialog instead of the engine's own. wplink.js finds its
	// editor through window.tinymce.get(), and on block editor screens that
	// global is core's TinyMCE 4, so the instance's own manager stands in for
	// the one synchronous call.
	function openLinkDialog( ed ) {
		var prev = window.tinymce;

		if ( ! window.wpLink ) {
			return;
		}
		window.tinymce = ed.editorManager;
		try {
			window.wpLink.open( ed.id );
		} finally {
			window.tinymce = prev;
		}
	}

	// A translated string from the page settings, with the English for a page
	// that printed none.
	function str( key, fallback ) {
		return ( settings.strings && settings.strings[ key ] ) || fallback;
	}

	function addLinkButtons( ed ) {
		ed.ui.registry.addButton( 'wplink', {
			icon: 'link',
			tooltip: str( 'insertLink', 'Insert/edit link' ),
			shortcut: 'Meta+K',
			onAction: function () {
				openLinkDialog( ed );
			}
		} );
		ed.ui.registry.addButton( 'wpunlink', {
			icon: 'unlink',
			tooltip: str( 'removeLink', 'Remove link' ),
			onAction: function () {
				ed.execCommand( 'unlink' );
			}
		} );
		ed.addShortcut( 'Meta+K', str( 'insertLink', 'Insert/edit link' ), function () {
			openLinkDialog( ed );
		} );
		// The keys the block editor (and the classic editor before it) had for
		// these; the engine has the commands but no shortcuts of its own.
		ed.addShortcut( 'Meta+Shift+K', str( 'removeLink', 'Remove link' ), function () {
			ed.execCommand( 'unlink' );
		} );
		ed.addShortcut( 'access+d', str( 'strikethrough', 'Strikethrough' ), function () {
			ed.execCommand( 'Strikethrough' );
		} );
		ed.addShortcut( 'access+x', str( 'inlineCode', 'Inline code' ), function () {
			ed.formatter.toggle( 'code' );
		} );
	}

	// One separator between two groups, none at either end.
	function tidySeparators( row ) {
		return row.replace( /(\s*\|\s*)+/g, ' | ' ).replace( /^\s*\|\s*|\s*\|\s*$/g, '' );
	}

	// A toolbar (rows of names, or one row as a string) without one button.
	function withoutButton( toolbar, name ) {
		function strip( row ) {
			return tidySeparators( String( row ).split( /\s+/ ).filter( function ( n ) {
				return n && n !== name;
			} ).join( ' ' ) );
		}
		if ( Array.isArray( toolbar ) ) {
			return toolbar.map( strip );
		}
		return 'string' === typeof toolbar ? strip( toolbar ) : toolbar;
	}

	// Whether a toolbar (rows of names, or one row as a string) has a button.
	function hasButton( toolbar, name ) {
		return ( Array.isArray( toolbar ) ? toolbar : [ toolbar ] ).some( function ( row ) {
			return 'string' === typeof row && row.split( /\s+/ ).indexOf( name ) !== -1;
		} );
	}

	// The media library hands inserted markup to window.send_to_editor, which
	// finds its target through window.tinymce. On screens that load core's
	// TinyMCE 4 next to the engine that global is core's, so wrap it: ours
	// first, then whatever core would have done.
	function installMediaBridge() {
		if ( window.send_to_editor && window.send_to_editor._editor42 ) {
			return;
		}
		var prev = window.send_to_editor;
		window.send_to_editor = function ( html ) {
			var id = window.wpActiveEditor;
			var ours = id && getInstance( id );

			if ( ours && ! ours.isHidden() ) {
				// Through the classic command, so captions and galleries arrive in
				// their editor form rather than as shortcode text.
				ours.execCommand( 'mceInsertContent', false, html );
				ours.focus();
			} else if ( prev ) {
				prev( html );
			} else if ( id && document.getElementById( id ) ) {
				document.getElementById( id ).value += html;
			}
		};
		window.send_to_editor._editor42 = true;
	}

	// Loads the engine into a document, once per window: this page, or the
	// block editor's canvas iframe when a block lives there.
	function loadEngine( doc ) {
		var win = doc.defaultView;
		var promise = enginePromises.get( win );

		if ( ! promise ) {
			promise = new Promise( function ( resolve, reject ) {
				var s;

				if ( win.editor42 ) {
					resolve();
					return;
				}
				s = doc.createElement( 'script' );
				s.src = settings.engineUrl;
				s.onload = resolve;
				s.onerror = function () {
					reject( new Error( 'Editor42 engine failed to load from ' + settings.engineUrl ) );
				};
				doc.head.appendChild( s );
			} );
			enginePromises.set( win, promise );
		}
		return promise;
	}

	// This page's address without the query and the file name, for an engine
	// that runs in another document.
	function pageBaseUrl() {
		return document.baseURI.replace( /[?#].*$/, '' ).replace( /[^/]*$/, '' );
	}

	// The theme's global stylesheet and font faces, once per page, so the text
	// is drawn the way the site draws it: from the block editor's settings
	// (minus the file sheets already in content_css) or, on a classic screen,
	// from the server. vw sizes are pinned to the page viewport
	// (pinViewportUnit), and body rules get an html in front to beat the skin.
	var themeStylesCache = null;

	function themeStyles() {
		var wp = window.wp;
		var store, styles, faces;
		var css = [];

		if ( null !== themeStylesCache ) {
			return themeStylesCache;
		}
		themeStylesCache = '';
		store = wp && wp.data && wp.blockEditor && wp.blockEditor.transformStyles ? wp.data.select( 'core/block-editor' ) : null;
		if ( store && store.getSettings ) {
			styles = ( store.getSettings().styles || [] ).filter( function ( style ) {
				return style && style.css && ! style.baseURL;
			} );
			css = wp.blockEditor.transformStyles( styles, '' ).filter( Boolean );
		}
		// A classic screen may carry the block editor's scripts without a
		// canvas, and then its store has no styles either.
		if ( ! css.length && settings.themeStyles ) {
			css = [ settings.themeStyles ];
		}
		if ( ! css.length ) {
			return themeStylesCache;
		}
		faces = Array.prototype.map.call( document.querySelectorAll( 'style.wp-fonts-local' ), function ( el ) {
			return el.textContent;
		} );
		themeStylesCache = faces.concat( css ).join( '\n' )
			.replace( /:root\s+:where\(\s*body\s*\)/g, ':root body' )
			.replace( /:where\(\s*body\s*\)/g, 'html body' )
			.replace( /(^|[\s,}])body(?=\s*\{)/g, '$1html body' )
			.replace( /(\d*\.?\d+)vw\b/g, 'calc($1 * var(--editor42-vw))' );
		return themeStylesCache;
	}

	// One vw of the canvas viewport, in the frame's root, kept current across
	// resizes: what the pinned sizes above read.
	function pinViewportUnit( ed ) {
		var win = ed.getContainer().ownerDocument.defaultView;

		function set() {
			var doc = ed.getDoc();

			if ( doc && doc.documentElement ) {
				doc.documentElement.style.setProperty( '--editor42-vw', ( win.innerWidth / 100 ) + 'px' );
			}
		}
		set();
		win.addEventListener( 'resize', set );
		ed.on( 'remove', function () {
			win.removeEventListener( 'resize', set );
		} );
	}

	// The block editor reads its shortcuts from the page document and the
	// canvas forwards every key there. Keys typed in the editor's toolbar,
	// menus and dialogs stop at its edge; only these travel on to the page.
	var ESCALATED = [
		[ 'primary', 's' ], // save
		[ 'access', 'h' ], // the keyboard shortcuts help
		[ 'access', 'o' ], // the list view
		[ 'primaryShift', ',' ], // the settings sidebar
		[ 'primaryShift', '\\' ], // distraction free mode
		[ 'secondary', 'm' ], // the code editor
		[ 'secondary', 'f' ], // fullscreen mode
		[ 'ctrl', '`' ], // the next editor region
		[ 'ctrlShift', '`' ], // the previous editor region
		[ 'ctrlShift', '~' ],
		[ 'access', 'n' ],
		[ 'access', 'p' ],
		[ 'primaryAlt', 't' ], // a new block before this one
		[ 'primaryAlt', 'y' ], // a new block after this one
		[ 'secondary', 't' ], // move the block up
		[ 'secondary', 'y' ], // move the block down
		[ 'primaryShift', 'd' ], // duplicate the block
		[ 'access', 'z' ] // remove the block (the block editor's undo brings it back, text and all)
	];

	function onBlockScreen() {
		return !! document.body && document.body.classList.contains( 'block-editor-page' );
	}

	function escalates( event ) {
		var keys = window.wp && window.wp.keycodes && window.wp.keycodes.isKeyboardEvent;

		if ( ! keys || 'keydown' !== event.type ) {
			return false;
		}
		return ESCALATED.some( function ( pair ) {
			return 'function' === typeof keys[ pair[ 0 ] ] && keys[ pair[ 0 ] ]( event, pair[ 1 ] );
		} );
	}

	// The same key dispatched inside the block editor: on the canvas iframe or
	// on the editor's container in the page, so both the handler around the
	// canvas and the page document hear it. The blocks store their text first.
	function forwardKey( event, ed ) {
		var container = ed.getContainer();
		var win = container ? container.ownerDocument.defaultView : window;
		var target = win !== window && win.frameElement ? win.frameElement : ( container && container.parentNode ) || document.body;
		var init = { bubbles: true, cancelable: true };
		var copy;

		[ 'key', 'code', 'keyCode', 'which', 'charCode', 'location', 'repeat', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'isComposing' ].forEach( function ( name ) {
			init[ name ] = event[ name ];
		} );
		event.preventDefault();
		document.dispatchEvent( new CustomEvent( 'editor42wp-flush' ) );
		copy = new window.KeyboardEvent( 'keydown', init );
		// Marked, so that a fence it passes on the way up never sends it again.
		copy.editor42Forwarded = true;
		target.dispatchEvent( copy );
	}

	function jailKeys( ed ) {
		var container = ed.getContainer();
		var doc = container ? container.ownerDocument : null;

		if ( ! doc || ! onBlockScreen() ) {
			return;
		}

		function fence( event ) {
			if ( event.editor42Forwarded ) {
				return;
			}
			event.stopPropagation();
			if ( escalates( event ) ) {
				forwardKey( event, ed );
			}
		}

		function fenceAll( el ) {
			if ( el.editor42Fenced ) {
				return;
			}
			el.editor42Fenced = true;
			[ 'keydown', 'keypress', 'keyup' ].forEach( function ( type ) {
				el.addEventListener( type, fence );
			} );
		}

		fenceAll( container );
		// The popup sink, one per instance, appended to the document body at init.
		Array.prototype.forEach.call( doc.querySelectorAll( '.editor42-t-editor42-aux' ), fenceAll );

		ed.on( 'keydown', function ( event ) {
			if ( escalates( event ) ) {
				event.stopPropagation();
				forwardKey( event, ed );
			}
		} );
	}

	function wrapOf( id ) {
		return document.getElementById( 'wp-' + id + '-wrap' );
	}

	function setMode( id, mode ) {
		var wrap = wrapOf( id );
		if ( wrap ) {
			wrap.classList.remove( 'tmce-active', 'html-active' );
			wrap.classList.add( 'tmce' === mode ? 'tmce-active' : 'html-active' );
		}
	}

	function editorOpts( id ) {
		return settings.editors[ id ] || { wpautop: true, visual: false };
	}

	// The block's column is only as wide as the theme's content, so its toolbar
	// is one row: the saved layout in its order, and whatever does not fit slides
	// out behind the "more" button.
	function blockToolbar( rows ) {
		if ( ! Array.isArray( rows ) || ! rows.length ) {
			return rows;
		}
		return tidySeparators( rows.join( ' | ' ) );
	}

	// First boot of an instance. The block passes its element in; the id
	// lookup is for the server rendered editors of this document.
	function bootEditor( id, el ) {
		var ta = el || document.getElementById( id );
		var doc = ta ? ta.ownerDocument : null;

		if ( ! ta || ! doc ) {
			return Promise.resolve( null );
		}

		return loadEngine( doc ).then( function () {
			var engine = doc.defaultView.editor42;
			var opts = editorOpts( id );
			var existing = engine.get( id );
			var cfg = {};
			var theme = '';
			var key;

			// An instance of this id is there already: the block editor mounts
			// a block twice in a row at times. One still starting on the same
			// element is waited for; one left on an element that is gone (a
			// canvas rebuilt under it) is removed and started over.
			if ( existing ) {
				if ( existing.getElement() === ta && ! existing.removed ) {
					if ( existing.initialized ) {
						return existing;
					}
					return new Promise( function ( resolve ) {
						existing.on( 'init', function () {
							resolve( existing );
						} );
						existing.on( 'remove', function () {
							resolve( null );
						} );
					} );
				}
				try {
					existing.remove();
				} catch ( e ) {
					// Nothing to keep of it.
				}
			}

			for ( key in settings.config ) {
				cfg[ key ] = settings.config[ key ];
			}
			cfg.target = ta;

			// Block instances live inside the block editor canvas: they grow with
			// their content like any other block, and the page chrome around them
			// is the block editor's, so the menubar and statusbar stay off.
			if ( opts.block ) {
				cfg.plugins = ( cfg.plugins || '' ) + ' autoresize';
				cfg.menubar = false;
				cfg.statusbar = false;
				cfg.width = '100%';
				cfg.toolbar = blockToolbar( cfg.toolbar );
				cfg.toolbar_mode = 'sliding';
			}

			// The text drawn the way the theme draws the site (and, in the block
			// editor, the blocks around it), with the frame's own inset kept.
			theme = themeStyles();
			if ( theme ) {
				cfg.content_style = ':root{--editor42-vw:' + ( doc.defaultView.innerWidth / 100 ) + 'px;}\n' +
					theme + '\nhtml body{margin:8px;}' +
					( cfg.content_style ? '\n' + cfg.content_style : '' );
			}

			// The two classic settings a wp_editor() call may carry: the lean
			// toolbar (teeny, the Simple preset here) and no Add Media.
			if ( opts.teeny && settings.toolbarSimple ) {
				cfg.toolbar = opts.block ? blockToolbar( settings.toolbarSimple ) : settings.toolbarSimple;
			}
			if ( false === opts.mediaButtons ) {
				cfg.toolbar = withoutButton( cfg.toolbar, 'wpmedia' );
			}

			// The engine takes the page address from its own window, and the
			// block editor's canvas iframe has none to speak of (a blob: URL).
			// Relative links in the text resolve against this page instead.
			if ( doc !== document ) {
				cfg.document_base_url = pageBaseUrl();
			}

			// The media library behind the Browse buttons of the image and media
			// dialogs, and behind pictures pasted or dropped into the text.
			if ( mediamod() ) {
				mediamod().configure( cfg, settings );
			}

			// A <noscript> block keeps its markup, as in the classic editor. With a
			// PreProcess listener on (the preview blocks have one) the engine would
			// write it back as escaped text, one more layer on every save. A script
			// or style block inside one goes on the way in (BeforeSetContent below).
			cfg.protect = ( cfg.protect || [] ).concat( [ /<noscript\b[\s\S]*?<\/noscript>/gi ] );

			cfg.setup = function ( ed ) {
				// Every save path funnels through editor.save() (the tab switch, the
				// form submit hook, hide(), remove()), so this wrapper is the seam.
				var origSave = ed.save.bind( ed );
				ed.save = function ( args ) {
					var el = ed.getElement();
					var elWrap = el ? wrapOf( el.id ) : null;
					var html;

					// The textarea is the live document while the first init runs and
					// in Text mode: a save must not write over it then.
					if ( ! ed.initialized || ( elWrap && elWrap.classList.contains( 'html-active' ) ) ) {
						return el && 'value' in el ? el.value : '';
					}

					html = toStorageContent( origSave( args ), opts );
					if ( el && 'value' in el ) {
						el.value = html;
					}
					return html;
				};

				// True while the editor parses text it loads (not a paste).
				var loading = false;

				ed.on( 'PreInit', function () {
					// A data: picture the post already has stays inline, as in the
					// classic editor; only pictures pasted or dropped in go to the
					// media library.
					ed.editorUpload.addFilter( function ( img ) {
						return ! img.hasAttribute( 'data-editor42-inline' );
					} );
					ed.serializer.addAttributeFilter( 'data-editor42-inline', function ( nodes ) {
						nodes.forEach( function ( node ) {
							node.attr( 'data-editor42-inline', null );
						} );
					} );

					// An empty paragraph stays only where the text had one: the browser's
					// parser invents them around stray tags, the classic editor's never did.
					ed.parser.addNodeFilter( 'p', function ( nodes ) {
						nodes.forEach( function ( node ) {
							if ( node.attr( 'data-editor42-spacer' ) ) {
								node.attr( 'data-editor42-spacer', null );
							} else if ( loading && isBlank( node ) ) {
								node.remove();
							}
						} );
					} );
				} );
				// The textarea always holds the storage form: core's autosave, the
				// block editor's meta box save and the Text tab all read it. The
				// engine loads it on init and on show(), and that is where the
				// editor form is made.
				ed.on( 'BeforeSetContent', function ( event ) {
					// This runs before the engine sets <noscript> blocks aside (protect
					// above), so the script or style block one holds goes here, and
					// before autop, which would leave line breaks where they stood.
					if ( event.content && /<noscript\b/i.test( event.content ) ) {
						event.content = event.content.replace( /<noscript\b[\s\S]*?<\/noscript>/gi, function ( block ) {
							return block.replace( /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '' );
						} );
					}
					if ( event.load && 'raw' !== event.format ) {
						event.content = toEditorContent( event.content || '', opts );
					}
					loading = !! event.content && ! event.selection && 'raw' !== event.format;
					if ( loading ) {
						event.content = markLoaded( event.content );
					}
				} );
				ed.on( 'SetContent', function () {
					loading = false;
				} );

				aliasCommands( ed );
				addLinkButtons( ed );
				if ( mediamod() ) {
					mediamod().setup( ed );
				}

				// Blocks copied in the block editor arrive wrapped in their
				// delimiters; see keepsBlocks() for where those may stay. Code
				// blocks never come in from the clipboard (stripPastedCode).
				ed.on( 'PastePreProcess', function ( event ) {
					if ( ! event.content ) {
						return;
					}
					event.content = stripPastedCode( event.content );
					if ( ! keepsBlocks( opts ) ) {
						event.content = stripBlockDelimiters( event.content );
					}
				} );

				// The TinyMCE 4 theme API (theme.resizeTo) that code written for the
				// classic editor still calls: the height is the editing area's.
				ed.on( 'init', function () {
					var settingUp = false;

					if ( ! ed.theme ) {
						ed.theme = {};
					}
					if ( ! ed.theme.resizeTo ) {
						ed.theme.resizeTo = function ( width, height ) {
							var container = ed.getContainer();
							var area = container && container.querySelector( '.editor42-t-edit-area' );

							if ( ! area ) {
								return;
							}
							height = Math.min( 5000, Math.max( 50, parseInt( height, 10 ) || 0 ) );

							// Only the height: the area sits in a flex row and gets its
							// width from that. Nothing is measured, so this holds at init.
							container.style.height = '';
							area.style.height = height + 'px';

							// Remembered per user, as the classic drag handle did. The init
							// call is a restore, not a choice, so it does not count.
							if ( ! settingUp && 'content' === ed.id && window.setUserSetting ) {
								window.setUserSetting( 'ed_size', height );
							}
						};
					}

					// The classic height (editor_height, with the ed_size user setting).
					if ( opts.height > 0 ) {
						settingUp = true;
						ed.theme.resizeTo( null, opts.height );
						settingUp = false;
					}

					// The status bar grip sizes the whole container; the size goes to
					// the editing area instead, so the height keeps its one meaning.
					ed.on( 'ResizeEditor', function () {
						var container = ed.getContainer();
						var area = container && container.querySelector( '.editor42-t-edit-area' );
						var total = container ? parseFloat( container.style.height ) : 0;

						if ( ! area || ! area.style.height || ! total ) {
							return;
						}
						container.style.height = '';
						ed.theme.resizeTo( null, total - ( container.offsetHeight - area.offsetHeight ) );
					} );
				} );

				// wplink.js reaches into the editor through editor.$, which this
				// engine does not ship: jQuery fills that seat, scoped to the editor's
				// document. Attribute writes go through the engine's dom; the
				// data-mce-href shadow wpLink sets is the TinyMCE 4 spelling, dropped.
				if ( ! ed.$ && window.jQuery ) {
					ed.$ = function ( selector, context ) {
						var $set = window.jQuery( selector, context || ed.getBody() );
						var origAttr = $set.attr;

						$set.attr = function ( name ) {
							if ( 'object' !== typeof name ) {
								return origAttr.apply( $set, arguments );
							}
							var attrs = {};
							for ( var k in name ) {
								if ( 'data-mce-href' !== k ) {
									attrs[ k ] = name[ k ];
								}
							}
							$set.each( function ( i, el ) {
								ed.dom.setAttribs( el, attrs );
							} );
							return $set;
						};
						return $set;
					};
				}

				// Core media and link flows target window.wpActiveEditor.
				ed.on( 'focus', function () {
					window.wpActiveEditor = ed.id;
				} );
			};

			var starting = engine.init( cfg );
			var pending = engine.get( id );

			// Known from the start, so a block that gives up while the engine is
			// still starting can remove it.
			if ( pending ) {
				instances[ id ] = pending;
				pending.on( 'remove', function () {
					if ( instances[ id ] === pending ) {
						delete instances[ id ];
					}
				} );
			}

			return starting.then( function ( editors ) {
				var wrap = wrapOf( id );

				// Removed while it was starting (a block unmounted at once): the
				// engine answers with no editor, and there is nothing to set up.
				if ( ! editors || ! editors[ 0 ] ) {
					return null;
				}

				booted.push( id );
				instances[ id ] = editors[ 0 ];
				if ( ! opts.block ) {
					keepTextareaCurrent( editors[ 0 ] );
				}
				jailKeys( editors[ 0 ] );

				// With Add Media on the toolbar, the WordPress button above the editor
				// steps aside while the Visual tab is on (editor.css); it comes back
				// in Text mode, where the toolbar is gone.
				if ( wrap ) {
					wrap.classList.toggle( 'editor42-toolbar-media', hasButton( cfg.toolbar, 'wpmedia' ) );
				}
				if ( theme ) {
					pinViewportUnit( editors[ 0 ] );
				}

				// The user flipped to Text while the engine was loading: land hidden.
				if ( wrap && wrap.classList.contains( 'html-active' ) ) {
					editors[ 0 ].hide();
				}

				viewsmod().bind( editors[ 0 ] );
				viewsmod().render( editors[ 0 ] );

				// Core integrations hook editors through this jQuery event, as the
				// classic editor announced its instances. A listener written for
				// TinyMCE 4 may throw; the editor is up all the same.
				if ( window.jQuery ) {
					try {
						window.jQuery( document ).trigger( 'tinymce-editor-init', [ editors[ 0 ] ] );
					} catch ( e ) {
						if ( window.console ) {
							window.console.error( e );
						}
					}
				}

				document.dispatchEvent( new CustomEvent( 'editor42wp-boot', { detail: { id: id } } ) );
				return editors[ 0 ];
			} );
		} );
	}

	function toVisual( id ) {
		var ed = getInstance( id );

		setMode( id, 'tmce' );

		if ( ed ) {
			// show() reloads the textarea, Text edits included, through the boundary.
			ed.show();
			viewsmod().render( ed );
			ed.focus();
		} else {
			bootEditor( id ).catch( function ( err ) {
				engineFailed( [ id ], err );
			} );
		}
	}

	// The engine did not load (a blocked script, a broken install): the plain
	// textarea stays, and a notice says so once. An instance that is up already
	// is left alone.
	function engineFailed( ids, err ) {
		var shown = document.querySelector( '.editor42-engine-notice' );
		var notice;

		ids = ids.filter( function ( id ) {
			var ed = getInstance( id );
			return ! ( ed && ed.initialized );
		} );
		ids.forEach( function ( id ) {
			setMode( id, 'html' );
		} );

		if ( ! shown && ids.length ) {
			notice = document.createElement( 'div' );
			notice.className = 'notice notice-error editor42-engine-notice';
			notice.textContent = ( settings.strings && settings.strings.engineFailed ) ||
				'Editor42 could not load its editor. The text editor is shown instead.';
			( wrapOf( ids[ 0 ] ) || document.body ).insertAdjacentElement( 'beforebegin', notice );
		}

		if ( window.console && err ) {
			window.console.error( err );
		}
	}

	function toText( id ) {
		var ed = getInstance( id );

		if ( ed && ! ed.isHidden() ) {
			ed.save(); // through the save wrapper: the textarea gets the storage form
			ed.hide();
		}
		setMode( id, 'html' );

		var ta = document.getElementById( id );
		if ( ta ) {
			ta.focus();
		}
	}

	function tabButton( id, mode, label ) {
		var b = document.createElement( 'button' );
		b.type = 'button';
		b.id = id + '-' + mode;
		b.className = 'wp-switch-editor switch-' + mode;
		b.setAttribute( 'data-wp-editor-id', id );
		b.textContent = label;
		return b;
	}

	function buildTabs( id ) {
		var wrap = wrapOf( id );
		var tools = document.getElementById( 'wp-' + id + '-editor-tools' );

		// Quicktags only spots (comment reply and friends) stay Text only, as in classic.
		if ( ! settings.rich || ! editorOpts( id ).visual || ! wrap ) {
			return;
		}

		// An editor Editor42 runs: its frame, its tabs and the row under the
		// post editor are drawn for the engine from here on (editor.css), in
		// both tabs and while the engine loads.
		wrap.classList.add( 'editor42-wrap' );
		if ( tools && tools.querySelector( '.wp-switch-editor' ) ) {
			return;
		}

		// Core prints the tools row only around its own TinyMCE or an Add Media
		// button, and an empty tabs container inside it: whatever is missing
		// goes up here (an editor rendered with media_buttons off has neither).
		if ( ! tools ) {
			tools = framePiece( id, 'editor-tools', 'wp-editor-tools hide-if-no-js' );
			wrap.insertBefore( tools, wrap.firstChild );
		}
		var tabs = tools.querySelector( '.wp-editor-tabs' );
		if ( ! tabs ) {
			tabs = framePiece( id, '', 'wp-editor-tabs' );
			tools.appendChild( tabs );
		}
		tabs.appendChild( tabButton( id, 'tmce', settings.strings.visual || 'Visual' ) );
		tabs.appendChild( tabButton( id, 'html', settings.strings.text || 'Text' ) );
		// The click stops here: where core's TinyMCE is loaded too (widgets, the
		// Customizer) its editor.js hears tab clicks and would start on this editor.
		tabs.addEventListener( 'click', onTabClick );
	}

	// A piece of the classic frame: <div id="wp-{id}-{part}" class="...">.
	function framePiece( id, part, className ) {
		var div = document.createElement( 'div' );

		if ( part ) {
			div.id = 'wp-' + id + '-' + part;
		}
		div.className = className;
		return div;
	}

	// The classic frame around a textarea, as core's editor.js builds it for a
	// visual editor; core builds it only around its own TinyMCE.
	function buildChrome( id, withMedia ) {
		var ta = document.getElementById( id );
		var wrap, tools, buttons, button, icon, container;

		if ( ! ta || wrapOf( id ) ) {
			return;
		}
		wrap = framePiece( id, 'wrap', 'wp-core-ui wp-editor-wrap tmce-active' );
		tools = framePiece( id, 'editor-tools', 'wp-editor-tools hide-if-no-js' );
		if ( withMedia ) {
			buttons = framePiece( id, 'media-buttons', 'wp-media-buttons' );
			button = document.createElement( 'button' );
			button.type = 'button';
			button.className = 'button insert-media add_media';
			button.setAttribute( 'data-editor', id );
			icon = document.createElement( 'span' );
			icon.className = 'wp-media-buttons-icon';
			button.appendChild( icon );
			button.appendChild( document.createTextNode( ' ' + str( 'addMedia', 'Add Media' ) ) );
			buttons.appendChild( button );
			tools.appendChild( buttons );
		}
		container = framePiece( id, 'editor-container', 'wp-editor-container' );
		ta.parentNode.insertBefore( wrap, ta );
		wrap.appendChild( tools );
		wrap.appendChild( container );
		container.appendChild( ta );
		ta.classList.add( 'wp-editor-area' );
		buildTabs( id );
	}

	function onTabClick( event ) {
		var button = event.target.closest ? event.target.closest( '.wp-switch-editor' ) : null;

		if ( ! button ) {
			return;
		}

		var id = button.getAttribute( 'data-wp-editor-id' );

		if ( ! id || ! settings.editors[ id ] ) {
			return;
		}
		event.stopPropagation();

		if ( button.classList.contains( 'switch-tmce' ) ) {
			toVisual( id );
		} else {
			toText( id );
		}
	}

	// WordPress makes the whole row under the post editor its drag handle. With
	// Visual on the grip is in the status bar, so a press there stays a press.
	function quietStatusRow() {
		var row = document.getElementById( 'post-status-info' );

		if ( ! row || ! settings.editors.content ) {
			return;
		}
		[ 'mousedown', 'mouseup' ].forEach( function ( type ) {
			row.addEventListener( type, function ( event ) {
				var ed = getInstance( 'content' );

				if ( ed && ! ed.isHidden() ) {
					event.stopImmediatePropagation();
				}
			}, true );
		} );
	}

	function start() {
		var ids = Object.keys( settings.editors ).filter( function ( id ) {
			return !! document.getElementById( id );
		} );
		// Visual first, always. The classic editor reopened the tab used last (the
		// editor user setting); this one neither reads nor writes it. Users with
		// the visual editor turned off in their profile get the Text editor alone.
		var visual = settings.rich;
		var pending = [];

		ids.forEach( buildTabs );
		quietStatusRow();
		adoptDynamicApi();
		installMediaBridge();

		if ( visual ) {
			ids.forEach( function ( id ) {
				if ( ! editorOpts( id ).visual ) {
					return;
				}
				setMode( id, 'tmce' );
				pending.push( bootEditor( id ) );
			} );
		}

		Promise.all( pending ).catch( function ( err ) {
			engineFailed( ids.filter( function ( id ) {
				return editorOpts( id ).visual;
			} ), err );
		} ).then( function () {
			window.editor42wpBooted = booted.slice();
			document.dispatchEvent( new CustomEvent( 'editor42wp-ready', { detail: { editors: booted.slice() } } ) );
		} );
	}

	// Core builds some editors at run time through the wp.editor JS API (the
	// classic Text widget). Route it onto this plugin, areas permitting. Block
	// editor screens stay out: there the API is the Classic block's.
	function adoptDynamicApi() {
		if ( ! settings.areas ) {
			return;
		}
		if ( document.body && document.body.classList.contains( 'block-editor-page' ) ) {
			return;
		}
		if ( ! window.wp || ! window.wp.editor || window.wp.editor._editor42 ) {
			return;
		}
		if ( 'function' !== typeof window.wp.editor.initialize ) {
			return;
		}

		var previous = {
			initialize: window.wp.editor.initialize,
			remove: window.wp.editor.remove
		};

		window.wp.editor.initialize = function ( id, args ) {
			var chrome = !! args && !! ( args.quicktags || args.mediaButtons );

			if ( args && false === args.tinymce ) {
				if ( previous.initialize ) {
					previous.initialize.call( window.wp.editor, id, args );
				}
				return;
			}
			settings.editors[ id ] = {
				wpautop: ! ( args && ( false === args.wpautop || ( args.tinymce && false === args.tinymce.wpautop ) ) ),
				visual: true,
				mediaButtons: ! args || false !== args.mediaButtons
			};
			// The classic frame first, then core's quicktags into it (its TinyMCE
			// left out), then the engine on the textarea.
			if ( chrome ) {
				buildChrome( id, false !== args.mediaButtons );
				if ( args.quicktags && previous.initialize ) {
					previous.initialize.call( window.wp.editor, id, { tinymce: false, quicktags: args.quicktags } );
				}
				setMode( id, 'tmce' );
			}
			bootEditor( id ).catch( function ( err ) {
				engineFailed( [ id ], err );
			} );
		};

		// Ours goes first (its remove() saves), then core drops its quicktags
		// and the frame, as it would for its own editor.
		window.wp.editor.remove = function ( id ) {
			var ed = getInstance( id );
			if ( ed ) {
				ed.remove();
			}
			if ( previous.remove ) {
				previous.remove.call( window.wp.editor, id );
			}
		};

		window.wp.editor._editor42 = true;
	}

	// Keeps the textarea current as the text changes, told the way a keystroke
	// would tell it: whoever reads the textarea (the widget's Save, the block
	// editor's meta box save, core's autosave) then sees the edit.
	function keepTextareaCurrent( ed ) {
		var timer = 0;

		if ( ! ed ) {
			return;
		}

		function push() {
			var ta = ed.getElement();

			timer = 0;
			if ( ed.removed || ! ed.initialized || ed.isHidden() ) {
				return;
			}
			ed.save( { set_dirty: false } );
			if ( ta && ta.dispatchEvent ) {
				ta.dispatchEvent( new window.Event( 'input', { bubbles: true } ) );
				ta.dispatchEvent( new window.Event( 'change', { bubbles: true } ) );
			}
		}

		ed.on( 'change input undo redo', function () {
			window.clearTimeout( timer );
			timer = window.setTimeout( push, 250 );
		} );
		ed.on( 'blur', push );
	}

	// Shows stored content in a running instance (the block editor's undo and
	// redo change a block by themselves), with a fresh history.
	function loadContent( id, raw ) {
		var ed = getInstance( id );

		if ( ! ed || ! ed.initialized ) {
			return false;
		}
		ed.setContent( toEditorContent( raw || '', editorOpts( id ) ) );
		ed.undoManager.clear();
		ed.undoManager.add();
		viewsmod().render( ed );
		return true;
	}

	// Public API for other admin code.
	window.editor42wp = {
		toVisual: toVisual,
		toText: toText,
		boot: bootEditor,
		load: loadContent,
		get: getInstance,
		all: allInstances,
		forget: forgetInstance,
		stripBlockDelimiters: stripBlockDelimiters
	};

	if ( 'loading' === document.readyState ) {
		document.addEventListener( 'DOMContentLoaded', start );
	} else {
		start();
	}
} )();
