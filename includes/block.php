<?php
/**
 * The Editor42 block: free-form rich text inside the block editor, stored as
 * plain HTML between the block comments like the core Custom HTML block.
 * Registered in both modes: a plugin can open the block editor somewhere even
 * where Editor42 is the default editor.
 *
 * @package Editor42
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Registers the block and its editor script.
 */
function editor42_register_block() {
	if ( ! editor42_has_block_editor() ) {
		return;
	}

	wp_register_script(
		'editor42-block',
		EDITOR42_URL . 'assets/js/block.js',
		array( 'wp-blocks', 'wp-element', 'wp-block-editor', 'wp-components', 'wp-data', 'wp-i18n', 'editor42-boot' ),
		EDITOR42_VERSION,
		true
	);
	wp_set_script_translations( 'editor42-block', 'editor42', EDITOR42_DIR . 'languages' );

	// An editor style reaches the block editor's canvas iframe too, which the
	// page stylesheet (editor.css) does not.
	wp_register_style(
		'editor42-block-editor',
		EDITOR42_URL . 'assets/css/block-editor.css',
		array(),
		EDITOR42_VERSION
	);

	register_block_type(
		'editor42/freeform',
		array(
			'api_version'   => 3,
			'editor_script' => 'editor42-block',
			'editor_style'  => 'editor42-block-editor',
			'attributes'    => array(
				'content' => array(
					'type'   => 'string',
					'source' => 'raw',
					'role'   => 'content',
				),
			),
		)
	);
}
add_action( 'init', 'editor42_register_block' );

/**
 * An Editor42 section at the top of the block inserter: inside a core category
 * the inserter lists core blocks first. Added in every editor context, or the
 * block lands in Uncategorized.
 *
 * @param array $categories Block categories.
 * @return array
 */
function editor42_block_category( $categories ) {
	foreach ( (array) $categories as $category ) {
		if ( isset( $category['slug'] ) && 'editor42' === $category['slug'] ) {
			return $categories;
		}
	}

	return array_merge(
		array(
			array(
				'slug'  => 'editor42',
				'title' => __( 'Editor42', 'editor42' ),
				'icon'  => null,
			),
		),
		(array) $categories
	);
}
add_filter( 'block_categories_all', 'editor42_block_category' );

/**
 * Lets the block's text into automatic excerpts (WordPress builds them from an
 * allowlist of block names).
 *
 * @param array $blocks Block names allowed in excerpts.
 * @return array
 */
function editor42_excerpt_blocks( $blocks ) {
	$blocks   = (array) $blocks;
	$blocks[] = 'editor42/freeform';
	return $blocks;
}
add_filter( 'excerpt_allowed_blocks', 'editor42_excerpt_blocks' );

/**
 * The block editor screen needs the same stack as the classic screens, plus
 * the link dialog assets a rendered classic editor brings along itself.
 */
function editor42_block_assets() {
	editor42_enqueue();
	wp_enqueue_script( 'wplink' );
	wp_enqueue_style( 'editor-buttons' );
}
add_action( 'enqueue_block_editor_assets', 'editor42_block_assets' );

/**
 * Prints the wpLink dialog markup on block editor screens; on classic screens
 * core prints it with the editor footer.
 */
function editor42_block_link_dialog() {
	if ( ! wp_script_is( 'editor42-block', 'enqueued' ) ) {
		return;
	}

	if ( ! class_exists( '_WP_Editors', false ) ) {
		require_once ABSPATH . WPINC . '/class-wp-editor.php';
	}

	_WP_Editors::wp_link_dialog();
}
add_action( 'admin_print_footer_scripts', 'editor42_block_link_dialog', 20 );
