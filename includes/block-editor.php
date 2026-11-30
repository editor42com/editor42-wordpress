<?php
/**
 * Turns the block editor off when Editor42 is the default editor. Filters
 * only, so switching the mode or deactivating the plugin restores the block
 * editor with nothing to clean up; in stock mode nothing is added.
 *
 * @package Editor42
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The callback behind every "no block editor" filter: named, so the plugin
 * can lift exactly its own filters when it asks what a post type would do
 * without them.
 *
 * @return bool
 */
function editor42_no_block_editor() {
	return false;
}

/**
 * Adds the block editor filters for the Editor42 mode, after every plugin has
 * loaded and before any screen asks.
 */
function editor42_apply_mode() {
	if ( 'editor42' !== editor42_settings()['mode'] ) {
		return;
	}

	// Posts and pages, all post types. Priority 100 to win over themes that flip it back.
	add_filter( 'use_block_editor_for_post', 'editor42_no_block_editor', 100 );
	add_filter( 'use_block_editor_for_post_type', 'editor42_no_block_editor', 100 );

	// The widgets screen stays classic too, or text widgets lose their visual editor.
	add_filter( 'use_widgets_block_editor', 'editor42_no_block_editor', 100 );

	// The same switches for sites that run the Gutenberg plugin on top of core.
	add_filter( 'gutenberg_can_edit_post', 'editor42_no_block_editor', 100 );
	add_filter( 'gutenberg_can_edit_post_type', 'editor42_no_block_editor', 100 );
}
add_action( 'init', 'editor42_apply_mode', 1 );
