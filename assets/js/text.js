/**
 * The paragraph boundary. WordPress stores post content in the loose classic
 * form (blank lines between paragraphs, wpautop restores the tags on output),
 * the editor works on full HTML. wp.editor's autop and removep do the
 * conversion where they are on the page; the own* functions mirror them for
 * the wp_editor() spots that load without wp.editor. What they keep from core:
 * paragraphs join on single newlines, blockquote content is wrapped and div
 * content is not, a lone comment (the more and nextpage markers) gets a
 * paragraph, list items get their Text mode " \t" indent back, and text after
 * <hr /> gets a blank line where text after a heading gets a newline.
 */
( function () {
	'use strict';

	var BLOCKS =
		'address|area|article|aside|blockquote|caption|col|colgroup|dd|details|div|dl|dt|' +
		'fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|legend|li|map|menu|' +
		'nav|ol|p|pre|section|style|summary|table|tbody|td|tfoot|th|thead|tr|ul';

	var OPEN_BLOCK = new RegExp( '(<(?:' + BLOCKS + ')(?: [^>]*)?/?>)', 'gi' );
	var CLOSE_BLOCK = new RegExp( '(</(?:' + BLOCKS + ')>)', 'gi' );
	var P_BEFORE_BLOCK = new RegExp( '<p>\\s*(</?(?:' + BLOCKS + ')(?: [^>]*)?/?>)', 'gi' );
	var P_AFTER_BLOCK = new RegExp( '(</?(?:' + BLOCKS + ')(?: [^>]*)?/?>)\\s*</p>', 'gi' );

	/**
	 * Loose form to full HTML.
	 *
	 * @param {string} text Loose content.
	 * @return {string} HTML with paragraphs.
	 */
	function ownAutop( text ) {
		var preTags = [];
		var chunks, out, chunk, i;

		if ( ! text || ! text.replace( /\s/g, '' ) ) {
			return '';
		}

		text = text.replace( /\r\n|\r/g, '\n' );

		// Shelter <pre> from every rewrite below.
		if ( text.indexOf( '<pre' ) !== -1 ) {
			text = text.replace( /<pre[\s\S]+?<\/pre>/gi, function ( match ) {
				preTags.push( match );
				return '<e42pre' + ( preTags.length - 1 ) + '>';
			} );
		}

		text += '\n\n';
		text = text.replace( /<br\s*\/?>\s*<br\s*\/?>/gi, '\n\n' );
		text = text.replace( OPEN_BLOCK, '\n$1' );
		text = text.replace( CLOSE_BLOCK, '$1\n\n' );
		text = text.replace( /\n[ \t]+</g, '\n<' ); // Text-mode list indents
		text = text.replace( /\n\s*\n+/g, '\n\n' );

		chunks = text.split( '\n\n' );
		out = [];

		for ( i = 0; i < chunks.length; i++ ) {
			chunk = chunks[ i ].replace( /^\s+|\s+$/g, '' );

			if ( ! chunk ) {
				continue;
			}

			if ( /^<e42pre\d+>$/.test( chunk ) ) {
				out.push( chunk );
			} else {
				out.push( '<p>' + chunk + '</p>' );
			}
		}

		text = out.join( '\n' ) + '\n';

		// Blockquote keeps paragraphs inside itself, every other block sheds them.
		text = text.replace( /<p>(<blockquote(?: [^>]*)?>)/gi, '$1<p>' );
		text = text.replace( /(<\/blockquote>)<\/p>/gi, '</p>$1' );
		text = text.replace( P_BEFORE_BLOCK, '$1' );
		text = text.replace( P_AFTER_BLOCK, '$1' );
		text = text.replace( /<p><\/p>\n?/g, '' );

		// A lone newline inside a paragraph is a soft break.
		text = text.replace( /<p>([\s\S]+?)<\/p>/g, function ( match, inner ) {
			return '<p>' + inner.replace( /\n/g, '<br />\n' ) + '</p>';
		} );

		for ( i = 0; i < preTags.length; i++ ) {
			text = text.replace( '<e42pre' + i + '>', preTags[ i ] );
		}

		return text;
	}

	/**
	 * Full HTML back to the loose form.
	 *
	 * @param {string} html Editor HTML.
	 * @return {string} Loose content.
	 */
	function ownRemovep( html ) {
		var saved = [];
		var i;

		if ( ! html ) {
			return '';
		}

		html = html.replace( /<(pre|script|style|textarea)( [^>]*)?>[\s\S]*?<\/\1>/gi, function ( match ) {
			saved.push( match );
			return '<e42keep' + ( saved.length - 1 ) + '>';
		} );

		html = html.replace( /\r\n|\r/g, '\n' );
		html = html.replace( /\s*<br\s*\/?>\s*/gi, '\n' );

		// A paragraph with attributes is meaningful markup and keeps both of its
		// tags: its closing tag is marked so the unwrap below passes it by.
		html = html.replace( /(<p [^>]+>[\s\S]*?)<\/p>/gi, '$1</p#>' );

		// Only bare paragraph tags unwrap. The marked one comes back on a line
		// of its own, one newline on each side, as core spaces it.
		html = html.replace( /<p>/gi, '' );
		html = html.replace( /<\/p>/gi, '\n\n' );
		html = html.replace( /<\/p#>\n*/g, '</p>\n' );
		html = html.replace( /\s*(<p [^>]+>[\s\S]*?<\/p>)/gi, '\n$1' );

		// Blockquote edges carry no blank padding.
		html = html.replace( /(<blockquote(?: [^>]*)?>)\n+/gi, '$1' );
		html = html.replace( /\n+(<\/blockquote>)/gi, '$1' );

		// List items get their Text-mode indent back.
		html = html.replace( /\n<li/gi, '\n \t<li' );

		// A rule keeps its blank line, unlike a heading (see the header note).
		html = html.replace( /(<hr(?: [^>]*)?\/?>)\n(?!\n)/gi, '$1\n\n' );

		html = html.replace( /\n\n\n+/g, '\n\n' );

		for ( i = 0; i < saved.length; i++ ) {
			html = html.replace( '<e42keep' + i + '>', saved[ i ] );
		}

		return html.replace( /^\s+|\s+$/g, '' );
	}

	// On block editor screens the classic editor utilities move aside to
	// wp.oldEditor (wp.editor is the React package there), so check both homes.
	function coreFn( name ) {
		var wp = window.wp;
		var homes = wp ? [ wp.editor, wp.oldEditor ] : [];
		var i;

		for ( i = 0; i < homes.length; i++ ) {
			if ( homes[ i ] && 'function' === typeof homes[ i ][ name ] ) {
				return homes[ i ][ name ];
			}
		}
		return null;
	}

	function autop( text ) {
		var fn = coreFn( 'autop' );
		return fn ? fn( text ) : ownAutop( text );
	}

	function removep( html ) {
		var fn = coreFn( 'removep' );
		return fn ? fn( html ) : ownRemovep( html );
	}

	window.editor42Text = {
		autop: autop,
		removep: removep,
		ownAutop: ownAutop,
		ownRemovep: ownRemovep
	};
} )();
