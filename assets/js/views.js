/**
 * Shortcode and embed previews. The storage form keeps media shortcodes and
 * embeddable URLs as plain text lines; in the editor each becomes a non
 * editable block that carries the text in a data attribute and shows the
 * preview core's own parsers return (parse-media-shortcode and parse-embed,
 * as the classic editor used them). Serialization is the exact inverse, byte
 * for byte. Without a preview the block shows the raw text.
 */
( function () {
	'use strict';

	// A line holding exactly one of these becomes a view. Type first, then the matcher.
	// The two WordPress markers are views too: invisible as comments, they are a
	// visible, deletable block here and their exact text on the way back.
	var LINE_TYPES = [
		{ type: 'more', re: /^<!--more(?: [^>]*)?-->$/i },
		{ type: 'nextpage', re: /^<!--nextpage-->$/i },
		{ type: 'gallery', re: /^\[gallery\b[^\]]*\]$/i },
		{ type: 'playlist', re: /^\[playlist\b[^\]]*\]$/i },
		{ type: 'video', re: /^\[video\b[^\]]*\][\s\S]*\[\/video\]$|^\[video\b[^\]]*\]$/i },
		{ type: 'audio', re: /^\[audio\b[^\]]*\][\s\S]*\[\/audio\]$|^\[audio\b[^\]]*\]$/i },
		{ type: 'embed', re: /^\[embed\b[^\]]*\][\s\S]*\[\/embed\]$/i },
		{ type: 'embed', re: /^https?:\/\/\S+$/i }
	];

	// Whatever encodeURIComponent leaves unescaped, plus the escapes themselves.
	var TOKEN = /@@E42VIEW:([A-Za-z0-9%._~!*'()-]*)@@/g;

	// A view block whose preview was stripped by the serializer hook below: only
	// the attributes are left, in the order placeholder() writes them.
	var EMPTY_VIEW = /<div class="editor42-wpview[^"]*"[^>]*data-wpview-text="([^"]*)"[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/div>/g;

	function settings() {
		return ( window.editor42wpSettings && window.editor42wpSettings.view ) || {};
	}

	function typeOf( line ) {
		for ( var i = 0; i < LINE_TYPES.length; i++ ) {
			if ( LINE_TYPES[ i ].re.test( line ) ) {
				return LINE_TYPES[ i ].type;
			}
		}
		return null;
	}

	function escapeHtml( text ) {
		return text.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' ).replace( /"/g, '&quot;' );
	}

	function label( type ) {
		var labels = settings().labels || {};
		return escapeHtml( labels[ type ] || type );
	}

	// What a block shows until its preview arrives, or for good when there is
	// none: the label, and the raw text for anything but the two markers.
	function inside( line, type ) {
		return '<span class="editor42-wpview-label">' + label( type ) + '</span>' +
			( 'more' === type || 'nextpage' === type ? '' : '<span class="editor42-wpview-raw">' + escapeHtml( line ) + '</span>' );
	}

	function placeholder( line, type ) {
		return '<div class="editor42-wpview editor42-wpview-' + type + '" contenteditable="false" data-wpview-type="' + type + '"' +
			' data-wpview-text="' + encodeURIComponent( line ) + '">' + inside( line, type ) + '</div>';
	}

	/**
	 * Storage form to editor form: view lines become placeholder blocks.
	 *
	 * @param {string} text Loose content.
	 * @return {string}
	 */
	function toEditor( text ) {
		if ( ! text ) {
			return text || '';
		}

		return text.split( '\n' ).map( function ( line ) {
			var trimmed = line.replace( /^\s+|\s+$/g, '' );
			var type = trimmed ? typeOf( trimmed ) : null;
			return type ? placeholder( trimmed, type ) : line;
		} ).join( '\n' );
	}

	// A hand-edited % sequence must not take the save down with it.
	function decode( enc ) {
		try {
			return decodeURIComponent( enc );
		} catch ( e ) {
			return enc;
		}
	}

	function decodeToken( m, enc ) {
		return decode( enc );
	}

	/**
	 * Editor form back to storage: placeholder blocks collapse to their text.
	 * Runs on the serialized HTML: the PreProcess hook in bind() empties every
	 * block first, so a regex swap does it without re-serializing the rest (a
	 * DOM round trip would normalize markup around it). A block that still
	 * carries a preview takes the detached DOM route.
	 *
	 * @param {string}  html      Editor HTML.
	 * @param {boolean} paragraph True when removep runs next: the token then
	 *                            travels inside a paragraph so removep spaces
	 *                            it like one.
	 * @return {string}
	 */
	function toStorage( html, paragraph ) {
		if ( ! html || html.indexOf( 'editor42-wpview' ) === -1 ) {
			return html || '';
		}

		// Without removep the token is padded with blank lines itself: adjacent
		// blocks must stay separate paragraphs in the loose form.
		function token( enc ) {
			return paragraph ? '<p>@@E42VIEW:' + enc + '@@</p>' : '\n\n@@E42VIEW:' + enc + '@@\n\n';
		}

		var out = html.replace( EMPTY_VIEW, function ( m, enc ) {
			return token( enc );
		} );

		if ( out.indexOf( 'editor42-wpview' ) !== -1 ) {
			var tpl = document.createElement( 'template' );
			tpl.innerHTML = out;
			tpl.content.querySelectorAll( '.editor42-wpview' ).forEach( function ( el ) {
				var marker = document.createElement( 'span' );
				marker.setAttribute( 'data-editor42-token', el.getAttribute( 'data-wpview-text' ) || '' );
				el.parentNode.replaceChild( marker, el );
			} );
			// innerHTML writes entities the engine never does (it serializes raw);
			// put the two that matter back so this path changes no byte either.
			out = tpl.innerHTML
				.replace( /<span data-editor42-token="([^"]*)"><\/span>/g, function ( m, enc ) {
					return token( enc );
				} )
				.replace( /&nbsp;/g, '\u00a0' )
				.replace( /<br>/g, '<br />' );
		}

		return out.replace( TOKEN, decodeToken ).replace( /\n{3,}/g, '\n\n' );
	}

	function request( body, done ) {
		var conf = settings();
		var data = new window.FormData();
		var key;

		for ( key in body ) {
			data.append( key, body[ key ] );
		}
		if ( conf.postId ) {
			data.append( 'post_ID', conf.postId );
		}

		window.fetch( conf.ajaxUrl, { method: 'POST', credentials: 'same-origin', body: data } )
			.then( function ( res ) { return res.json(); } )
			.then( function ( json ) { done( json && json.success ? json.data : null ); } )
			.catch( function () { done( null ); } );
	}

	function previewHtml( data ) {
		if ( ! data ) {
			return '';
		}
		if ( 'string' === typeof data ) {
			return data;
		}
		return ( data.head || '' ) + ( data.body || data.html || '' );
	}

	function renderOne( el ) {
		var text = decode( el.getAttribute( 'data-wpview-text' ) || '' );
		var type = el.getAttribute( 'data-wpview-type' );
		var shortcode = text;

		// A block that came back through the serializer (the source code
		// dialog sets back what getContent wrote) is empty: fill it again.
		if ( ! el.querySelector( '.editor42-wpview-label' ) ) {
			el.innerHTML = inside( text, type );
		}
		el.setAttribute( 'data-wpview-rendered', '1' );

		// The markers have nothing to fetch, the label is the preview.
		if ( 'more' === type || 'nextpage' === type ) {
			return;
		}

		if ( 'embed' === type && ! /^\[embed/i.test( text ) ) {
			shortcode = '[embed]' + text + '[/embed]';
		}

		request(
			{
				action: 'embed' === type ? 'parse-embed' : 'parse-media-shortcode',
				shortcode: shortcode,
				type: 'embed' === type ? 'embed' : undefined
			},
			function ( data ) {
				var html = previewHtml( data );
				if ( html ) {
					el.innerHTML = html;
					// Scripts never run in a preview, and the word count would read them as words. A gallery
					// takes its columns from content.css, not from the style block older themes print with it.
					el.querySelectorAll( 'gallery' === type ? 'script, style' : 'script' ).forEach( function ( node ) {
						node.parentNode.removeChild( node );
					} );
				}
			}
		);
	}

	/**
	 * Fills every unrendered view block in an editor with its preview.
	 *
	 * @param {Object} ed Editor instance.
	 */
	function render( ed ) {
		if ( ! ed || ed.removed || ! ed.getBody() ) {
			return;
		}
		ed.getBody().querySelectorAll( '.editor42-wpview:not([data-wpview-rendered])' ).forEach( renderOne );
	}

	// Double click on a gallery opens the media library's gallery editor on it.
	function editGallery( ed, el ) {
		var media = window.wp && window.wp.media;
		var text = decode( el.getAttribute( 'data-wpview-text' ) || '' );

		if ( ! media || ! media.gallery ) {
			return;
		}

		var frame = media.gallery.edit( text );

		frame.state( 'gallery-edit' ).on( 'update', function ( selection ) {
			var updated = media.gallery.shortcode( selection ).string();
			el.setAttribute( 'data-wpview-text', encodeURIComponent( updated ) );
			el.removeAttribute( 'data-wpview-rendered' );
			el.innerHTML = inside( updated, 'gallery' );
			renderOne( el );
			ed.undoManager.add();
		} );
	}

	function bind( ed ) {
		ed.on( 'dblclick', function ( event ) {
			var el = event.target && event.target.closest ? event.target.closest( '.editor42-wpview' ) : null;
			if ( el && 'gallery' === el.getAttribute( 'data-wpview-type' ) ) {
				editGallery( ed, el );
			}
		} );

		// Content set from outside (the source code dialog, an undo or redo of
		// that) holds the blocks the way the serializer wrote them: empty.
		ed.on( 'SetContent undo redo', function () {
			render( ed );
		} );

		// The serializer works on a clone of the body: drop every preview there,
		// so the serialized block is the empty div toStorage() swaps by regex.
		ed.on( 'PreProcess', function ( event ) {
			if ( ! event.node || ! event.node.querySelectorAll ) {
				return;
			}
			event.node.querySelectorAll( '.editor42-wpview' ).forEach( function ( el ) {
				el.textContent = '';
				el.removeAttribute( 'data-wpview-rendered' );
			} );
		} );
	}

	window.editor42Views = {
		toEditor: toEditor,
		toStorage: toStorage,
		render: render,
		bind: bind
	};
} )();
