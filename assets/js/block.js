/**
 * The Editor42 block: one engine instance per block, plain HTML in and out.
 * Engine loading, the save wrapper, captions and previews are boot.js's; this
 * file wires a block shaped shell around it. The engine runs in whichever
 * document the block is in (the canvas iframe, or the page), the glue around
 * it (the media library, the link dialog, the store) is always the page's.
 */
( function ( wp ) {
	'use strict';

	var el = wp.element.createElement;
	var __ = wp.i18n.__;

	// The Editor42 logo: the text cursor on its green square.
	var ICON = el(
		'svg',
		{ xmlns: 'http://www.w3.org/2000/svg', width: 24, height: 24, viewBox: '0 0 24 24' },
		el( 'rect', { width: 24, height: 24, rx: 4.5, fill: '#14D251' } ),
		el( 'path', {
			fill: '#fff',
			transform: 'translate(0.75 0.75) scale(0.9375)',
			d: 'M13,19A1,1 0 0,0 14,20H16V22H13.5C12.95,22 12,21.55 12,21C12,21.55 11.05,22 10.5,22H8V20H10A1,1 0 0,0 11,19V5A1,1 0 0,0 10,4H8V2H10.5C11.05,2 12,2.45 12,3C12,2.45 12.95,2 13.5,2H16V4H14A1,1 0 0,0 13,5V19Z'
		} )
	);

	// Blocks whose saved HTML stands on its own, so it can become free-form
	// content. Layout blocks (group, columns, cover, gallery, buttons) get their
	// layout from WordPress when the page renders and dynamic blocks save no
	// HTML at all: as plain HTML they would fall apart, so they stay out.
	var CONVERTIBLE = [
		'core/paragraph', 'core/heading', 'core/list', 'core/list-item', 'core/quote', 'core/pullquote',
		'core/preformatted', 'core/code', 'core/verse', 'core/table', 'core/image', 'core/separator',
		'core/details', 'core/embed', 'core/shortcode', 'core/more', 'core/nextpage',
		'core/freeform', 'core/html', 'editor42/freeform'
	];

	// A Read More tag in the stored form.
	var MORE = /<!--more(?:\s[^>]*)?-->\n?/g;

	function blockSettings( id ) {
		var settings = window.editor42wpSettings;

		if ( ! settings || ! window.editor42wp ) {
			return null;
		}

		// Raw HTML between the block comments: paragraphs are real tags here,
		// wpautop never touches block content, so the boundary must not either.
		settings.editors[ id ] = { wpautop: false, visual: true, height: 0, block: true };
		return settings;
	}

	function convertible( block ) {
		return !! block && CONVERTIBLE.indexOf( block.name ) !== -1 && ( block.innerBlocks || [] ).every( convertible );
	}

	function listOf( blocks ) {
		return Array.isArray( blocks ) ? blocks : [ blocks ];
	}

	// The Classic block stores the loose classic form, paragraphs as blank
	// lines; this block stores real tags. The paragraphs are restored on the
	// way in, the way WordPress restores them when it renders the post.
	function paragraphs( text ) {
		return window.editor42Text ? window.editor42Text.autop( text || '' ) : text || '';
	}

	// Blocks as Editor42 content: serialized, the block comments dropped, and
	// captioned pictures in the classic caption form the editor keeps. A
	// Classic block among them goes in with its paragraphs restored.
	function contentOf( blocks ) {
		var html = wp.blocks.serialize( blocks.map( function ( block ) {
			return 'core/freeform' === block.name
				? wp.blocks.createBlock( 'core/html', { content: paragraphs( block.attributes.content ) } )
				: block;
		} ) );

		if ( window.editor42wp && window.editor42wp.stripBlockDelimiters ) {
			html = window.editor42wp.stripBlockDelimiters( html );
		}
		if ( window.editor42Captions ) {
			html = window.editor42Captions.toLoose( html );
		}
		return html.replace( /\n{3,}/g, '\n\n' ).trim();
	}

	// The stored form as it reads without an engine: captions as figures.
	function staticHtml( content ) {
		return window.editor42Captions ? window.editor42Captions.toEditor( content ) : content;
	}

	// Whether an instance still has its editing frame. A browser reloads an
	// iframe that moves in the DOM, and the block editor moves block nodes
	// when blocks are reordered: the engine is then left holding a body that
	// is no longer in its frame.
	function alive( ed ) {
		var container = ed && ! ed.removed ? ed.getContainer() : null;
		var frame = container ? container.querySelector( 'iframe' ) : null;

		return !! ( frame && frame.contentDocument && ed.getBody() && frame.contentDocument.body === ed.getBody() );
	}

	// The canvas iframe in the page, when the instance runs inside one.
	function canvasOf( ed ) {
		var container = ed.getContainer();
		var win = container ? container.ownerDocument.defaultView : null;

		return win && win !== window ? win.frameElement : null;
	}

	// The nearest ancestor that really scrolls, or null when the document does.
	function scrollerOf( node ) {
		var doc = node.ownerDocument;
		var parent = node.parentElement;

		while ( parent && parent !== doc.body && parent !== doc.documentElement ) {
			if ( /auto|scroll|overlay/.test( doc.defaultView.getComputedStyle( parent ).overflowY ) && parent.scrollHeight > parent.clientHeight + 1 ) {
				return parent;
			}
			parent = parent.parentElement;
		}
		return null;
	}

	// Where a floating toolbar goes, in the instance's own document: the top
	// of the visible canvas, or right under the block editor's block toolbar
	// when that one is parked there (it is in the page, above a canvas iframe).
	function stickLine( node, canvas ) {
		var scroller = scrollerOf( node );
		var line = scroller ? Math.max( 0, scroller.getBoundingClientRect().top ) : 0;
		var offset = canvas ? canvas.getBoundingClientRect().top : 0;
		var bars = document.querySelectorAll( '.block-editor-block-contextual-toolbar' );
		var i, box;

		for ( i = 0; i < bars.length; i++ ) {
			box = bars[ i ].getBoundingClientRect();
			if ( box.height && box.bottom - offset > line && box.top - offset < line + 24 ) {
				line = box.bottom - offset;
			}
		}
		return line;
	}

	// Keeps the toolbar of a long block in view: it slides down with the view
	// inside the editor's frame. Scripted, because in the page the canvas wraps
	// its blocks in an element that claims the scrolling without doing it.
	function stickHeader( ed ) {
		var container = ed.getContainer();
		var header = container ? container.querySelector( '.editor42-t-editor-header' ) : null;
		var doc = container ? container.ownerDocument : document;
		var win = doc.defaultView;
		var canvas = canvasOf( ed );
		var frame = 0;
		var unsubscribe;

		if ( ! header ) {
			return function () {};
		}

		function place() {
			var shift = 0;
			var box;

			frame = 0;
			if ( ed.removed ) {
				return;
			}
			// Fullscreen has the toolbar at the top anyway; a zoomed out
			// canvas is not edited.
			if ( ! container.classList.contains( 'editor42-t-fullscreen' ) && ! doc.documentElement.classList.contains( 'is-zoomed-out' ) ) {
				box = container.getBoundingClientRect();
				shift = Math.max( 0, Math.min( stickLine( container, canvas ) - box.top, box.height - header.offsetHeight ) );
			}
			header.style.transform = shift ? 'translateY(' + Math.round( shift ) + 'px)' : '';
			container.classList.toggle( 'editor42-block-stuck', shift > 0 );
		}

		function schedule() {
			if ( ! frame ) {
				frame = window.requestAnimationFrame( place );
			}
		}

		doc.addEventListener( 'scroll', schedule, true );
		win.addEventListener( 'resize', schedule );
		if ( doc !== document ) {
			document.addEventListener( 'scroll', schedule, true );
			window.addEventListener( 'resize', schedule );
		}
		ed.on( 'ResizeEditor FullscreenStateChanged NodeChange focus blur', schedule );
		// The block toolbar comes and goes with the selection.
		unsubscribe = wp.data.subscribe( schedule );
		schedule();

		return function () {
			doc.removeEventListener( 'scroll', schedule, true );
			document.removeEventListener( 'scroll', schedule, true );
			window.removeEventListener( 'resize', schedule );
			try {
				win.removeEventListener( 'resize', schedule );
			} catch ( e ) {
				// A canvas window that is already gone.
			}
			if ( unsubscribe ) {
				unsubscribe();
			}
			if ( frame ) {
				window.cancelAnimationFrame( frame );
			}
			header.style.transform = '';
		};
	}

	// Fullscreen and an open dialog are states of the page (editor.css): the
	// block editor's top bar and block toolbar step aside, and a canvas iframe
	// is raised over the page, since the engine reaches no further than its frame.
	function settleChrome() {
		var dialogs = 0;
		var fullscreen = false;

		window.editor42wp.all().forEach( function ( ed ) {
			dialogs += ed.editor42Dialogs || 0;
			fullscreen = fullscreen || !! ed.editor42Fullscreen;
		} );
		document.body.classList.toggle( 'editor42-block-modal', dialogs > 0 );
		document.body.classList.toggle( 'editor42-block-fullscreen', fullscreen );
	}

	function watchChrome( ed ) {
		ed.editor42Dialogs = 0;
		ed.editor42Fullscreen = false;
		ed.on( 'OpenWindow', function () {
			ed.editor42Dialogs++;
			settleChrome();
		} );
		ed.on( 'CloseWindow', function () {
			ed.editor42Dialogs = Math.max( 0, ed.editor42Dialogs - 1 );
			settleChrome();
		} );
		ed.on( 'FullscreenStateChanged', function ( event ) {
			ed.editor42Fullscreen = !! event.state;
			settleChrome();
		} );
		ed.on( 'remove', function () {
			ed.editor42Dialogs = 0;
			ed.editor42Fullscreen = false;
			settleChrome();
		} );
	}

	// Where the block editor shows blocks without editing them (the inserter
	// and transform previews, the style book, revisions) or keeps this block
	// locked, the block shows its HTML and boots no engine.
	function useStatic() {
		var preview = wp.data.useSelect( function ( select ) {
			var store = select( 'core/block-editor' );
			var settings = store && store.getSettings ? store.getSettings() : null;

			if ( ! settings ) {
				return false;
			}
			return 'isPreviewMode' in settings ? !! settings.isPreviewMode : !! settings.__unstableIsPreviewMode;
		}, [] );
		var mode = wp.blockEditor.useBlockEditingMode ? wp.blockEditor.useBlockEditingMode() : 'default';

		return preview || 'disabled' === mode;
	}

	function Edit( props ) {
		var id = 'editor42-block-' + props.clientId;
		var content = props.attributes.content || '';
		var taRef = wp.element.useRef( null );
		var latest = wp.element.useRef( content );
		var engine = wp.element.useRef( null );
		var generationHook = wp.element.useState( 0 );
		var generation = generationHook[ 0 ];
		var setGeneration = generationHook[ 1 ];
		var failedHook = wp.element.useState( false );
		var failed = failedHook[ 0 ];
		var setFailed = failedHook[ 1 ];
		var isStatic = useStatic();
		var blockProps = wp.blockEditor.useBlockProps( {
			className: 'editor42-block' + ( isStatic ? ' editor42-block-static' : '' )
		} );

		latest.current = content;

		wp.element.useEffect( function () {
			var settings = blockSettings( id );
			var ta = taRef.current;
			var timer = 0;
			var unstick = null;
			var cancelled = false;
			var bootedWith;

			if ( isStatic || ! settings || ! ta ) {
				return undefined;
			}

			// The stored form the engine starts from.
			bootedWith = ta.value;

			function flushNow() {
				if ( engine.current ) {
					engine.current.flush();
				}
			}

			// A shortcut travelling on to the block editor (boot.js): a save
			// must have the latest text.
			document.addEventListener( 'editor42wp-flush', flushNow );

			window.editor42wp.boot( id, ta ).then( function ( ed ) {
				var since = 0;
				var loading = false;
				var state;
				var container;
				var frame;

				// The block was unmounted while the engine was starting (the
				// block editor mounts a block twice in a row at times).
				if ( cancelled || ! ed || ed.removed ) {
					return;
				}

				// Push editor changes into the block attribute: the attribute is
				// what the block editor serializes and undoes. Only real changes,
				// so that focus and blur leave the history alone.
				function sync() {
					window.clearTimeout( timer );
					timer = 0;
					since = 0;
					if ( ! ed.initialized || ! alive( ed ) ) {
						return;
					}
					ed.save();
					if ( ta.value !== state.written ) {
						state.written = ta.value;
						props.setAttributes( { content: ta.value } );
					}
				}

				state = {
					written: bootedWith,
					flush: sync,
					// Content the block editor changed by itself, shown in the
					// instance without being written back as a new change.
					load: function ( raw ) {
						window.clearTimeout( timer );
						timer = 0;
						since = 0;
						if ( ! alive( ed ) ) {
							return;
						}
						loading = true;
						try {
							window.editor42wp.load( id, raw );
						} finally {
							loading = false;
						}
						state.written = raw;
					}
				};
				engine.current = state;

				// The block may have changed while the engine was loading.
				if ( latest.current !== state.written ) {
					state.load( latest.current );
				}

				// Debounced, but never starved: a long burst of edits still lands
				// in the store once a second, and leaving the editor flushes at
				// once, so a Publish click right after typing saves everything.
				ed.on( 'change input undo redo SetContent', function () {
					var now = Date.now();

					if ( loading ) {
						return;
					}
					if ( ! since ) {
						since = now;
					}
					window.clearTimeout( timer );
					timer = window.setTimeout( sync, now - since > 1000 ? 0 : 250 );
				} );
				ed.on( 'blur', sync );

				// Clicking into the engine iframe does not reach the block
				// wrapper, so tell the block editor about the selection itself.
				ed.on( 'focus', function () {
					if ( window.wp.data ) {
						window.wp.data.dispatch( 'core/block-editor' ).selectBlock( props.clientId );
					}
				} );

				// The block editor moved the block's node (blocks reordered),
				// and the editing frame reloaded blank with it. The engine is
				// dead then: a fresh one starts on a new textarea.
				container = ed.getContainer();
				frame = container ? container.querySelector( 'iframe' ) : null;
				if ( frame ) {
					frame.addEventListener( 'load', function () {
						if ( ! alive( ed ) ) {
							setGeneration( function ( n ) {
								return n + 1;
							} );
						}
					} );
				}

				watchChrome( ed );
				unstick = stickHeader( ed );
			} ).catch( function ( err ) {
				// The engine did not load (a blocked script, a broken install).
				if ( window.console ) {
					window.console.error( err );
				}
				if ( ! cancelled ) {
					setFailed( true );
				}
			} );

			return function () {
				var ed = window.editor42wp.get( id );
				var container = ed ? ed.getContainer() : null;

				cancelled = true;
				window.clearTimeout( timer );
				document.removeEventListener( 'editor42wp-flush', flushNow );
				if ( unstick ) {
					unstick();
				}
				engine.current = null;
				delete settings.editors[ id ];

				if ( ed ) {
					try {
						ed.remove();
					} catch ( e ) {
						// A dead frame, or a canvas document already gone.
					}
					window.editor42wp.forget( id );
					settleChrome();
					if ( container && container.parentNode ) {
						container.parentNode.removeChild( container );
					}
				}
			};
		}, [ generation, isStatic ] );

		// The block goes away, or the block editor rebuilds its canvas: keep
		// what was typed in the last moments. A layout effect, so this runs
		// while the editor is still in the page.
		wp.element.useLayoutEffect( function () {
			return function () {
				if ( engine.current ) {
					engine.current.flush();
				}
			};
		}, [] );

		// The block changed without the instance: the block editor's undo and
		// redo, or a Read More tag moved out of it. Show the block's content.
		wp.element.useEffect( function () {
			if ( engine.current && content !== engine.current.written ) {
				engine.current.load( content );
			}
		}, [ content ] );

		// Back to separate blocks, the way the Classic block does it.
		function convertToBlocks() {
			var blocks;

			if ( engine.current ) {
				engine.current.flush();
			}
			blocks = wp.blocks.rawHandler( {
				HTML: wp.data.select( 'core/block-editor' ).getBlockAttributes( props.clientId ).content || ''
			} );
			wp.data.dispatch( 'core/block-editor' ).replaceBlocks(
				props.clientId,
				blocks.length ? blocks : wp.blocks.createBlock( 'core/paragraph' )
			);
		}

		if ( isStatic ) {
			return el( 'div', blockProps, el( wp.element.RawHTML, null, staticHtml( content ) ) );
		}

		var controls = el(
			wp.blockEditor.BlockControls,
			{ key: 'controls' },
			el(
				wp.components.ToolbarGroup,
				null,
				el( wp.components.ToolbarButton, { onClick: convertToBlocks }, __( 'Convert to blocks', 'editor42' ) )
			)
		);

		// No engine: the block is edited as HTML.
		if ( failed || ! window.editor42wp ) {
			return el(
				'div',
				blockProps,
				controls,
				el( 'p', { key: 'note', className: 'editor42-block-note' },
					__( 'Editor42 could not load its editor. The block is edited as HTML.', 'editor42' ) ),
				el( 'textarea', {
					key: 'fallback',
					value: content,
					rows: 8,
					style: { width: '100%', fontFamily: 'monospace' },
					onChange: function ( event ) {
						// The editor's own rule holds here too: no script, no style block.
						props.setAttributes( { content: event.target.value.replace( /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '' ) } );
					}
				} )
			);
		}

		return el(
			'div',
			blockProps,
			controls,
			el( 'textarea', {
				key: 'engine-' + generation,
				ref: taRef,
				id: id,
				defaultValue: content,
				style: { width: '100%' }
			} )
		);
	}

	function passContent( attributes ) {
		return { content: attributes.content || '' };
	}

	// A Read More tag inserted in an Editor42 instance is the post's only one:
	// WordPress splits a post at the first tag and ignores the rest. So the
	// block editor drops the others, a More block or a tag in another block.
	document.addEventListener( 'editor42wp-more', function ( event ) {
		var from = event.detail && event.detail.id;
		var editor = wp.data.select( 'core/block-editor' );
		var actions = wp.data.dispatch( 'core/block-editor' );
		var drop = [];

		if ( ! editor || ! editor.getClientIdsWithDescendants ) {
			return;
		}

		editor.getClientIdsWithDescendants().forEach( function ( clientId ) {
			var name = editor.getBlockName( clientId );
			var text;

			if ( 'core/more' === name ) {
				drop.push( clientId );
			} else if ( ( 'editor42/freeform' === name || 'core/freeform' === name ) && 'editor42-block-' + clientId !== from ) {
				text = editor.getBlockAttributes( clientId ).content || '';
				if ( text.indexOf( '<!--more' ) !== -1 ) {
					actions.updateBlockAttributes( clientId, { content: text.replace( MORE, '' ) } );
				}
			}
		} );

		if ( drop.length ) {
			actions.removeBlocks( drop, false );
		}
	} );

	wp.blocks.registerBlockType( 'editor42/freeform', {
		// API 3: the block edits inside the block editor's canvas iframe, like
		// the core blocks, so the post editor keeps its iframe with this block
		// in the post.
		apiVersion: 3,
		title: __( 'Editor42', 'editor42' ),
		description: __( 'Free-form rich text edited with Editor42.', 'editor42' ),
		icon: ICON,
		category: 'editor42',
		keywords: [
			__( 'classic', 'editor42' ),
			__( 'freeform', 'editor42' ),
			__( 'tinymce', 'editor42' ),
			__( 'rich text', 'editor42' ),
			__( 'wysiwyg', 'editor42' )
		],
		attributes: {
			content: {
				type: 'string',
				source: 'raw',
				role: 'content'
			}
		},
		supports: {
			className: false,
			customClassName: false,
			html: false
		},
		transforms: {
			from: [
				// The Classic block holds the loose classic form: its paragraphs
				// come back as tags on the way in. The Custom HTML block holds
				// plain HTML already, so it converts as it is.
				{
					type: 'block',
					blocks: [ 'core/freeform' ],
					transform: function ( attributes ) {
						return wp.blocks.createBlock( 'editor42/freeform', { content: paragraphs( attributes.content ) } );
					}
				},
				{
					type: 'block',
					blocks: [ 'core/html' ],
					transform: function ( attributes ) {
						return wp.blocks.createBlock( 'editor42/freeform', passContent( attributes ) );
					}
				},
				// Any selection of text-like blocks, one or several at once (other
				// Editor42 blocks included), becomes one Editor42 block.
				{
					type: 'block',
					blocks: [ '*' ],
					isMultiBlock: true,
					isMatch: function ( attributes, blocks ) {
						var list = blocks ? listOf( blocks ) : [];

						return list.length > 0 && list.every( convertible ) &&
							! ( 1 === list.length && 'editor42/freeform' === list[ 0 ].name );
					},
					__experimentalConvert: function ( blocks ) {
						return wp.blocks.createBlock( 'editor42/freeform', { content: contentOf( listOf( blocks ) ) } );
					}
				}
			],
			to: [
				{
					type: 'block',
					blocks: [ 'core/freeform' ],
					transform: function ( attributes ) {
						return wp.blocks.createBlock( 'core/freeform', passContent( attributes ) );
					}
				},
				{
					type: 'block',
					blocks: [ 'core/html' ],
					transform: function ( attributes ) {
						return wp.blocks.createBlock( 'core/html', passContent( attributes ) );
					}
				}
			]
		},
		edit: Edit,
		save: function ( props ) {
			return el( wp.element.RawHTML, null, props.attributes.content || '' );
		}
	} );
} )( window.wp );
