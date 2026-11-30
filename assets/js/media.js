/**
 * The WordPress media library from inside the editor: Add Media, the two page
 * markers, the Browse buttons, pasted pictures, and core's own Image Details
 * dialog on a selected image. The dialog is core JS used at run time; this
 * file reads the image into the shape it expects and writes the answer back
 * as classic markup.
 */
( function () {
	'use strict';

	function media() {
		return window.wp && window.wp.media;
	}

	function capmod() {
		return window.editor42Captions;
	}

	function viewsmod() {
		return window.editor42Views;
	}

	function escapeAttr( text ) {
		return capmod().escapeAttr( text );
	}

	// An image in the text, as opposed to the picture of a preview block.
	function plainImage( node ) {
		return !! node && 'IMG' === node.nodeName && ! ( node.closest && node.closest( '.editor42-wpview' ) );
	}

	// The image and whatever wraps it: the link, and the caption figure.
	function partsOf( img ) {
		var link = img.parentNode && 'A' === img.parentNode.nodeName ? img.parentNode : null;
		var figure = img.closest ? img.closest( 'figure' ) : null;
		return { img: img, link: link, figure: figure, root: figure || link || img };
	}

	// Everything the Image Details dialog shows, read from the classic markup.
	function readImage( img ) {
		var parts = partsOf( img );
		var classes = ( img.getAttribute( 'class' ) || '' ).split( /\s+/ ).filter( Boolean );
		var extra = [];
		var data = {
			attachment_id: false,
			size: 'custom',
			caption: '',
			align: 'none',
			extraClasses: '',
			link: '',
			linkUrl: '',
			linkClassName: '',
			linkTargetBlank: false,
			linkRel: '',
			title: img.getAttribute( 'title' ) || '',
			alt: img.getAttribute( 'alt' ) || '',
			url: img.getAttribute( 'src' ) || '',
			width: parseInt( img.getAttribute( 'width' ), 10 ) || img.naturalWidth || 0,
			height: parseInt( img.getAttribute( 'height' ), 10 ) || img.naturalHeight || 0
		};
		var m;

		data.customWidth = data.width;
		data.customHeight = data.height;

		classes.forEach( function ( name ) {
			if ( ( m = /^wp-image-(\d+)$/.exec( name ) ) ) {
				data.attachment_id = parseInt( m[ 1 ], 10 );
			} else if ( ( m = /^size-(.+)$/.exec( name ) ) ) {
				data.size = m[ 1 ];
			} else if ( ( m = /^align(left|right|center|none)$/.exec( name ) ) ) {
				data.align = m[ 1 ];
			} else {
				extra.push( name );
			}
		} );
		data.extraClasses = extra.join( ' ' );

		if ( parts.figure ) {
			var figcaption = parts.figure.querySelector( 'figcaption' );
			m = /\balign(left|right|center|none)\b/.exec( parts.figure.getAttribute( 'class' ) || '' );
			if ( m ) {
				data.align = m[ 1 ];
			}
			if ( figcaption ) {
				data.caption = figcaption.innerHTML;
			}
		}

		if ( parts.link ) {
			data.linkUrl = parts.link.getAttribute( 'href' ) || '';
			data.linkTargetBlank = '_blank' === parts.link.getAttribute( 'target' );
			data.linkRel = parts.link.getAttribute( 'rel' ) || '';
			data.linkClassName = parts.link.getAttribute( 'class' ) || '';
			data.link = data.linkUrl === data.url ? 'file' : 'custom';
		}

		return data;
	}

	// The dialog's answer as classic markup: the image, its link, and the
	// [caption] shortcode when there is a caption. The same shape the media
	// library inserts, so the caption boundary turns it into the editor form.
	function buildMarkup( data ) {
		var classes = data.extraClasses ? data.extraClasses.split( /\s+/ ).filter( Boolean ) : [];
		var width = data.width;
		var height = data.height;
		var attrs = [];
		var html;

		if ( 'custom' === data.size ) {
			width = data.customWidth || width;
			height = data.customHeight || height;
		}
		if ( ! data.caption ) {
			classes.push( 'align' + ( data.align || 'none' ) );
		}
		if ( data.attachment_id ) {
			classes.push( 'wp-image-' + data.attachment_id );
			if ( data.size && 'custom' !== data.size ) {
				classes.push( 'size-' + data.size );
			}
		}

		attrs.push( 'class="' + escapeAttr( classes.join( ' ' ) ) + '"' );
		attrs.push( 'src="' + escapeAttr( data.url ) + '"' );
		attrs.push( 'alt="' + escapeAttr( data.alt || '' ) + '"' );
		if ( width ) {
			attrs.push( 'width="' + parseInt( width, 10 ) + '"' );
		}
		if ( height ) {
			attrs.push( 'height="' + parseInt( height, 10 ) + '"' );
		}
		if ( data.title ) {
			attrs.push( 'title="' + escapeAttr( data.title ) + '"' );
		}
		html = '<img ' + attrs.join( ' ' ) + ' />';

		if ( data.linkUrl ) {
			var linkAttrs = [ 'href="' + escapeAttr( data.linkUrl ) + '"' ];
			if ( data.linkClassName ) {
				linkAttrs.push( 'class="' + escapeAttr( data.linkClassName ) + '"' );
			}
			if ( data.linkTargetBlank ) {
				linkAttrs.push( 'target="_blank"' );
			}
			if ( data.linkRel ) {
				linkAttrs.push( 'rel="' + escapeAttr( data.linkRel ) + '"' );
			}
			html = '<a ' + linkAttrs.join( ' ' ) + '>' + html + '</a>';
		}

		if ( data.caption ) {
			html = '[caption' +
				( data.attachment_id ? ' id="attachment_' + data.attachment_id + '"' : '' ) +
				' align="align' + ( data.align || 'none' ) + '"' +
				( width ? ' width="' + parseInt( width, 10 ) + '"' : '' ) +
				']' + html + data.caption + '[/caption]';
		}

		return html;
	}

	function replaceImage( ed, img, data ) {
		var parts = partsOf( img );
		var html = capmod() ? capmod().toEditor( buildMarkup( data ) ) : buildMarkup( data );

		ed.undoManager.transact( function () {
			ed.selection.select( parts.root );
			ed.insertContent( html );
		} );
		ed.nodeChanged();
	}

	function editImage( ed, img ) {
		var frame;

		if ( ! media() ) {
			ed.execCommand( 'editor42Image' );
			return;
		}

		frame = media()( {
			frame: 'image',
			state: 'image-details',
			metadata: readImage( img )
		} );

		function apply( data ) {
			replaceImage( ed, img, data );
			frame.detach();
		}

		frame.state( 'image-details' ).on( 'update', apply );
		frame.state( 'replace-image' ).on( 'replace', apply );
		frame.on( 'close', function () {
			ed.focus();
			frame.detach();
		} );

		frame.open();
	}

	function removeImage( ed, img ) {
		var root = partsOf( img ).root;

		ed.undoManager.transact( function () {
			ed.dom.remove( root );
		} );
		ed.nodeChanged();
	}

	function selectedImage( ed ) {
		var node = ed.selection.getNode();
		return plainImage( node ) ? node : null;
	}

	function insertMarker( ed, text ) {
		// A post has one Read More tag (WordPress splits at the first), so
		// inserting it again moves it here; other editors on the page drop theirs.
		if ( /^<!--more/.test( text ) ) {
			ed.dom.select( '.editor42-wpview-more' ).forEach( function ( el ) {
				ed.dom.remove( el );
			} );
			document.dispatchEvent( new window.CustomEvent( 'editor42wp-more', { detail: { id: ed.id } } ) );
		}
		ed.insertContent( viewsmod() ? viewsmod().toEditor( text ) : text );
		if ( viewsmod() ) {
			viewsmod().render( ed );
		}
	}

	// Attachments handed out by the picker and the uploader, by URL, so that the
	// picture that lands in the text can be marked as that attachment.
	var known = {};

	// The address without a query: the engine adds a cache buster to the src
	// of a picture it just uploaded (images_reuse_filename), and keeps the
	// address as given in its own data-editor42-src.
	function plainUrl( url ) {
		return ( url || '' ).replace( /[?#].*$/, '' );
	}

	function remember( url, id, width, height ) {
		if ( url && id ) {
			known[ plainUrl( url ) ] = { id: id, width: width || 0, height: height || 0 };
		}
	}

	// The marks WordPress puts on a picture from the media library: the
	// attachment class gives it its responsive sizes on the page.
	function tagAttachments( ed ) {
		var tagged = false;

		ed.dom.select( 'img' ).forEach( function ( img ) {
			var item = known[ plainUrl( img.getAttribute( 'data-editor42-src' ) || img.getAttribute( 'src' ) ) ];

			if ( ! item || /\bwp-image-\d+\b/.test( img.className ) ) {
				return;
			}
			ed.dom.addClass( img, 'wp-image-' + item.id );
			if ( ! /\bsize-[\w-]+\b/.test( img.className ) ) {
				ed.dom.addClass( img, 'size-full' );
			}
			if ( item.width && item.height && ! img.getAttribute( 'width' ) ) {
				ed.dom.setAttribs( img, { width: item.width, height: item.height } );
			}
			tagged = true;
		} );

		return tagged;
	}

	// Browse in the image and media dialogs: the media library, one file.
	function pickFile( callback, value, meta ) {
		var isImage = meta && 'image' === meta.filetype;
		var l10n = media().view && media().view.l10n ? media().view.l10n : {};
		var frame = media()( {
			title: isImage ? l10n.chooseImage : l10n.addMedia,
			library: { type: isImage ? 'image' : [ 'video', 'audio' ] },
			button: { text: l10n.select },
			multiple: false
		} );

		frame.on( 'select', function () {
			var item = frame.state().get( 'selection' ).first().toJSON();

			remember( item.url, item.id, item.width, item.height );
			callback( item.url, isImage ? {
				alt: item.alt || '',
				width: item.width ? String( item.width ) : '',
				height: item.height ? String( item.height ) : ''
			} : {} );
		} );
		frame.on( 'close', function () {
			frame.detach();
		} );
		frame.open();
	}

	// Tags the pictures and, when one was tagged, tells whoever keeps a copy of
	// the content (the block) through the change event.
	function tagAndNotify( ed ) {
		var fire = ed.dispatch || ed.fire;
		if ( ! ed.removed && ed.initialized && tagAttachments( ed ) ) {
			fire.call( ed, 'change' );
		}
	}

	// Marks the uploaded picture once the engine has swapped it in. That happens
	// right after the upload resolves, and it does not always announce itself.
	function retagSoon() {
		[ 0, 300, 1200 ].forEach( function ( delay ) {
			window.setTimeout( function () {
				var instances = window.editor42wp && window.editor42wp.all ? window.editor42wp.all() : [];
				instances.forEach( tagAndNotify );
			}, delay );
		} );
	}

	// A translated string from the page settings, with the English for a page
	// that printed none.
	function str( key, fallback ) {
		var strings = window.editor42wpSettings && window.editor42wpSettings.strings;
		return ( strings && strings[ key ] ) || fallback;
	}

	function uploadFailed() {
		return str( 'uploadFailed', 'The picture could not be uploaded.' );
	}

	// Where the media library itself uploads to: its settings, printed on every
	// screen that has the library (the same on WordPress and ClassicPress).
	function uploader() {
		var plupload = window._wpPluploadSettings;
		return plupload && plupload.defaults && plupload.defaults.url ? plupload.defaults : null;
	}

	// Pictures pasted or dropped into the text go to the media library, as the
	// block editor does it, instead of into the post as inline data.
	function upload( blobInfo ) {
		var target = uploader();
		var view = window.editor42wpSettings && window.editor42wpSettings.view;
		var params = target.multipart_params || {};
		var data = new window.FormData();

		Object.keys( params ).forEach( function ( key ) {
			data.append( key, params[ key ] );
		} );
		if ( view && view.postId ) {
			data.append( 'post_id', view.postId );
		}
		data.append( 'async-upload', blobInfo.blob(), blobInfo.filename() );

		return window.fetch( target.url, { method: 'POST', credentials: 'same-origin', body: data } )
			.then( function ( response ) {
				return response.json();
			} )
			.catch( function () {
				return null;
			} )
			.then( function ( answer ) {
				var item = answer && answer.success ? answer.data : null;

				if ( ! item || ! item.url ) {
					throw { message: ( answer && answer.data && answer.data.message ) || uploadFailed(), remove: true };
				}
				remember( item.url, item.id, item.width, item.height );
				retagSoon();
				return item.url;
			} );
	}

	// What the Insert/edit media dialog makes of a URL: a video or audio file is
	// left to the engine (a <video> or <audio> WordPress keeps for every role),
	// any other link goes in on its own line, so the site embeds it the
	// WordPress way and the editor previews it (views.js). An iframe would be
	// stripped on save for a user without unfiltered_html.
	function resolveMediaUrl( data, resolve ) {
		var url = String( data.url || '' ).trim();

		if ( ! url || /\.(mp3|m4a|wav|mp4|webm|ogg)$/i.test( url.replace( /[?#].*$/, '' ) ) ) {
			resolve( { html: '' } );
			return;
		}
		resolve( { html: '<p>' + escapeAttr( url ) + '</p>' } );
	}

	/**
	 * Media options for an editor's init config: the media library behind the
	 * Browse buttons, where pasted pictures go, and what a media URL becomes.
	 *
	 * @param {Object} cfg  Init config, filled in place.
	 * @param {Object} conf Plugin settings for the page.
	 */
	function configure( cfg, conf ) {
		cfg.media_url_resolver = resolveMediaUrl;
		if ( media() ) {
			cfg.file_picker_types = 'image media';
			cfg.file_picker_callback = pickFile;
		}
		if ( conf && conf.upload && uploader() ) {
			cfg.images_upload_handler = upload;
			cfg.images_reuse_filename = true;
		} else {
			// Nowhere to upload to: keep pasted pictures out rather than inline.
			cfg.paste_data_images = false;
		}
	}

	/**
	 * Registers the buttons and the image toolbar on an editor instance.
	 *
	 * @param {Object} ed Editor instance, inside its setup callback.
	 */
	function setup( ed ) {
		// A dashed rule for the Read More tag; the engine has no icon for it and
		// its own overflow icon reads as "more options".
		ed.ui.registry.addIcon( 'wp-more', '<svg width="24" height="24"><path d="M3 12h4m3 0h4m3 0h4" stroke="currentColor" stroke-width="2" fill="none"></path></svg>' );

		ed.ui.registry.addButton( 'wpmedia', {
			icon: 'gallery',
			tooltip: str( 'addMedia', 'Add Media' ),
			onAction: function () {
				if ( media() && media().editor ) {
					media().editor.open( ed.id, {
						frame: 'post',
						state: 'insert',
						title: media().view && media().view.l10n ? media().view.l10n.addMedia : str( 'addMedia', 'Add Media' ),
						multiple: true
					} );
				}
			}
		} );

		ed.ui.registry.addButton( 'wp_more', {
			icon: 'wp-more',
			tooltip: str( 'readMore', 'Insert Read More tag' ),
			onAction: function () {
				insertMarker( ed, '<!--more-->' );
			}
		} );

		ed.ui.registry.addButton( 'wp_page', {
			icon: 'page-break',
			tooltip: str( 'pageBreak', 'Insert Page Break tag' ),
			onAction: function () {
				insertMarker( ed, '<!--nextpage-->' );
			}
		} );

		// The two buttons of the image toolbar act on the selected image.
		function onImage( action ) {
			return function () {
				var img = selectedImage( ed );
				if ( img ) {
					action( ed, img );
				}
			};
		}

		ed.ui.registry.addButton( 'wpimageedit', {
			icon: 'edit-image',
			tooltip: str( 'editImage', 'Edit image' ),
			onAction: onImage( editImage )
		} );

		ed.ui.registry.addButton( 'wpimageremove', {
			icon: 'remove',
			tooltip: str( 'removeImage', 'Remove image' ),
			onAction: onImage( removeImage )
		} );

		ed.ui.registry.addContextToolbar( 'wpimage', {
			predicate: plainImage,
			items: 'wpimageedit wpimageremove',
			position: 'node',
			scope: 'node'
		} );

		// Double click on an image opens the same dialog, as the classic editor did.
		ed.on( 'dblclick', function ( event ) {
			if ( plainImage( event.target ) ) {
				editImage( ed, event.target );
			}
		} );

		// A picture from the picker or an upload gets its attachment marks once
		// it is in the text: after the image dialog, and after an upload.
		ed.on( 'ExecCommand change', function () {
			if ( Object.keys( known ).length ) {
				tagAndNotify( ed );
			}
		} );
	}

	window.editor42Media = {
		setup: setup,
		configure: configure,
		readImage: readImage,
		buildMarkup: buildMarkup
	};
} )();
