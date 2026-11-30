/**
 * The [caption] boundary. WordPress stores a captioned image as the [caption]
 * shortcode, the editor works on a figure:
 *
 *   database   [caption id="attachment_123" align="alignright" width="300"]
 *              <img class="wp-image-123 size-medium" ... /> Caption text[/caption]
 *
 *   editor     <figure class="image wp-caption alignright" style="width: 300px;">
 *                <img class="wp-image-123 size-medium" ... >
 *                <figcaption class="wp-caption-text">Caption text</figcaption>
 *              </figure>
 *
 * The "image" class is what the engine's caption UI looks for and never
 * reaches the database; only a figure carrying it goes back to [caption], a
 * figure the post itself has stays. Everything between the image and
 * [/caption] is the caption text, an <a> around the image survives both ways,
 * and an empty caption collapses to the bare image, as WordPress does. The
 * older spellings (the caption attribute, the shortcode's own id or class)
 * are read too and come back out as they went in.
 */
( function () {
	'use strict';

	// [caption <attrs>]<a...>?<img ...>?</a>?<caption text>[/caption]
	var SHORTCODE = /\[caption([^\]]*)\]\s*((?:<a\b[^>]*>)?<img\b[^>]*\/?>(?:<\/a>)?)?([\s\S]*?)\[\/caption\]/gi;
	var FIGURE = /<figure\b([^>]*)>([\s\S]*?)<\/figure>/gi;

	// The classes the figure gets from the caption itself; any other one is the shortcode's own.
	var OWN_CLASS = /^(?:image|wp-caption|align(?:left|right|center|none))$/;
	var ALIGN = /\balign(left|right|center|none)\b/;

	function attr( list, name ) {
		var m = new RegExp( '(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|(\\S+))', 'i' ).exec( list || '' );
		return m ? ( m[ 1 ] || m[ 2 ] || m[ 3 ] || '' ) : '';
	}

	function escapeAttr( value ) {
		return String( value ).replace( /&/g, '&amp;' ).replace( /"/g, '&quot;' ).replace( /</g, '&lt;' );
	}

	function extraClasses( list ) {
		return ( list || '' ).split( /\s+/ ).filter( function ( name ) {
			return name && ! OWN_CLASS.test( name );
		} );
	}

	/**
	 * Loose form to the editor form: [caption] becomes a figure.
	 *
	 * @param {string} text Content in the storage form.
	 * @return {string} Content with figures.
	 */
	function toEditor( text ) {
		if ( ! text || text.indexOf( '[caption' ) === -1 ) {
			return text || '';
		}

		return text.replace( SHORTCODE, function ( match, attrs, image, caption ) {
			var align = attr( attrs, 'align' ) || 'alignnone';
			var width = attr( attrs, 'width' );
			var id = attr( attrs, 'id' );
			var style = width ? ' style="width: ' + parseInt( width, 10 ) + 'px;"' : '';
			var classes = [ 'image', 'wp-caption', align ].concat( extraClasses( attr( attrs, 'class' ) ) );

			// The text after the image, or the caption attribute of the older form.
			caption = caption.replace( /^\s+|\s+$/g, '' ) || attr( attrs, 'caption' );

			if ( ! image ) {
				return match; // hand-written shortcode with no image inside, leave it alone
			}
			if ( ! caption ) {
				return image; // empty caption collapses to the bare image, like WordPress
			}

			return '<figure class="' + escapeAttr( classes.join( ' ' ) ) + '"' + ( id ? ' id="' + escapeAttr( id ) + '"' : '' ) + style + '>' +
				image +
				'<figcaption class="wp-caption-text">' + caption + '</figcaption>' +
				'</figure>';
		} );
	}

	/**
	 * Editor form back to the loose form: a figure with a figcaption becomes [caption].
	 *
	 * @param {string}  html       Editor HTML.
	 * @param {boolean} keepBlocks True for a post made of blocks: the figures of
	 *                             its image blocks are block markup and stay.
	 * @return {string} Content in the storage form.
	 */
	function toLoose( html, keepBlocks ) {
		if ( ! html || html.indexOf( '<figure' ) === -1 ) {
			return html || '';
		}

		return html.replace( FIGURE, function ( match, figAttrs, inner ) {
			var capMatch = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec( inner );
			var imgMatch = /((?:<a\b[^>]*>)?<img\b[^>]*\/?>(?:<\/a>)?)/i.exec( inner );

			if ( ! imgMatch ) {
				return match; // some other figure, not ours to touch
			}
			// Only the figures written here and by the engine's image dialog are
			// captions, both carry "image". Any other figure is the post's own
			// markup and stays as written, as in the classic editor.
			if ( ! /(^|\s)image(\s|$)/.test( attr( figAttrs, 'class' ) ) ) {
				return match;
			}
			if ( keepBlocks && /(^|\s)wp-block-/.test( attr( figAttrs, 'class' ) ) ) {
				return match;
			}

			// A figure around an image with no caption element left (the user deleted
			// it whole): back to a bare image, alignment moved onto the image, and the
			// figure class that only the editor knows never reaches storage.
			if ( ! capMatch ) {
				var figAlign = ALIGN.exec( attr( figAttrs, 'class' ) );
				var bare = imgMatch[ 1 ];
				if ( figAlign && ! ALIGN.test( bare ) ) {
					bare = bare.replace( /<img\b/i, '<img class="align' + figAlign[ 1 ] + '"' );
					bare = bare.replace( /class="align(\w+)"([^>]*?)\sclass="([^"]*)"/i, 'class="align$1 $3"$2' );
				}
				return bare;
			}

			var figClass = attr( figAttrs, 'class' );
			var caption = capMatch[ 1 ].replace( /^\s+|\s+$/g, '' );
			var image = imgMatch[ 1 ];
			var alignMatch = ALIGN.exec( figClass );
			var align = alignMatch ? 'align' + alignMatch[ 1 ] : 'alignnone';
			var idMatch = /\bwp-image-(\d+)\b/.exec( image );
			var id = attr( figAttrs, 'id' ) || ( idMatch ? 'attachment_' + idMatch[ 1 ] : '' );
			var extra = extraClasses( figClass );
			var width = attr( ( /<img\b([^>]*)>/i.exec( image ) || [ '', '' ] )[ 1 ], 'width' );

			if ( ! width ) {
				var styleWidth = /width:\s*(\d+)px/i.exec( attr( figAttrs, 'style' ) );
				width = styleWidth ? styleWidth[ 1 ] : '';
			}

			if ( ! caption ) {
				return image; // caption text deleted in the editor, drop the wrapper
			}

			// The image itself must not carry alignment, with a caption it lives on the shortcode.
			image = image.replace( /(<img\b[^>]*?)\s*\bclass="([^"]*)"/i, function ( m, head, classes ) {
				var cleaned = classes.replace( /\balign(?:left|right|center|none)\b\s*/g, '' ).replace( /\s+/g, ' ' ).replace( /^\s+|\s+$/g, '' );
				return head + ( cleaned ? ' class="' + cleaned + '"' : '' );
			} );

			return '[caption' +
				( id ? ' id="' + escapeAttr( id ) + '"' : '' ) +
				' align="' + escapeAttr( align ) + '"' +
				( width ? ' width="' + parseInt( width, 10 ) + '"' : '' ) +
				( extra.length ? ' class="' + escapeAttr( extra.join( ' ' ) ) + '"' : '' ) +
				// A space between the picture and its text, as WordPress writes it.
				']' + image + ' ' + caption + '[/caption]';
		} );
	}

	window.editor42Captions = {
		toEditor: toEditor,
		toLoose: toLoose,
		escapeAttr: escapeAttr
	};
} )();
