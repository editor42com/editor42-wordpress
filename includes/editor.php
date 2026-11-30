<?php
/**
 * Swaps the visual editor on the classic screen.
 *
 * Core renders every wp_editor() without its own TinyMCE ('tinymce' => false),
 * so it prints the toolbar row, the quicktags Text editor and the textarea;
 * the plugin's JS mounts the bundled engine on that textarea. Core's own init
 * targets its TinyMCE 4 (theme "modern", wp* plugins) and binds the tabs
 * through tinymce.$, none of which a TinyMCE 6 engine has, and owning the
 * boot makes the swap apply to every wp_editor() on the page.
 *
 * @package Editor42
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Registry of the editors rendered on this page: id => settings we care about.
 *
 * @param string|null $add_id   Editor id to register.
 * @param array       $settings Its wp_editor() settings.
 * @return array Registered editors.
 */
function editor42_editors( $add_id = null, $settings = array() ) {
	static $editors = array();

	if ( null !== $add_id ) {
		$height = empty( $settings['editor_height'] ) ? 0 : (int) $settings['editor_height'];

		// The ed_size user setting (the height the user last dragged the editor to)
		// beats the caller's editor_height. Core applies it the same way, but only
		// after the wp_editor_settings filter has already run, so it is mirrored here.
		if ( 'content' === $add_id && $height ) {
			$autoresize = isset( $settings['tinymce']['wp_autoresize_on'] ) && $settings['tinymce']['wp_autoresize_on'];
			$dragged    = $autoresize ? 0 : (int) get_user_setting( 'ed_size' );

			if ( $dragged ) {
				$height = min( 5000, max( 50, $dragged ) );
			}
		}

		$editors[ $add_id ] = array(
			// Core turns wpautop off for a post that already has blocks, but it fills in
			// that default after this filter has run, so an unset value is read the same
			// way here. Running autop over block markup would take the blocks apart.
			'wpautop'      => isset( $settings['wpautop'] ) ? (bool) $settings['wpautop'] : ! has_blocks(),
			// Editors that never asked for TinyMCE (quicktags only spots like the
			// comment reply box) keep their classic Text-only behavior.
			'visual'       => ! isset( $settings['tinymce'] ) || false !== $settings['tinymce'],
			'height'       => $height,
			// Two classic settings the caller may pass: no Add Media for this
			// editor, and the lean toolbar (the Simple preset here).
			'mediaButtons' => ! isset( $settings['media_buttons'] ) || false !== $settings['media_buttons'],
			'teeny'        => ! empty( $settings['teeny'] ),
		);
	}

	return $editors;
}

/**
 * Whether a post type would use the block editor if this plugin stood aside.
 *
 * Our own use_block_editor_for_post_type filter has to step out of the way for
 * the question to mean anything; other plugins' opinions stay in.
 *
 * @param string $post_type Post type name.
 * @return bool
 */
function editor42_post_type_wants_blocks( $post_type ) {
	if ( ! editor42_has_block_editor() || ! function_exists( 'use_block_editor_for_post_type' ) ) {
		return false;
	}

	$ours = has_filter( 'use_block_editor_for_post_type', 'editor42_no_block_editor' );
	if ( false !== $ours ) {
		remove_filter( 'use_block_editor_for_post_type', 'editor42_no_block_editor', $ours );
	}

	$wants = use_block_editor_for_post_type( $post_type );

	if ( false !== $ours ) {
		add_filter( 'use_block_editor_for_post_type', 'editor42_no_block_editor', $ours );
	}

	return $wants;
}

/**
 * Whether Editor42 takes a given wp_editor() instance: the main content editor
 * of a post type the block editor would run on follows the mode setting, every
 * other editor (product descriptions, post types without block support, plugin
 * fields, front end forms) the areas setting. Without a block editor every
 * post content field counts as main.
 *
 * @param string $editor_id Editor id.
 * @return bool
 */
function editor42_takes( $editor_id ) {
	$settings = editor42_settings();

	$is_main = false;
	if ( 'content' === $editor_id && is_admin() && function_exists( 'get_current_screen' ) ) {
		$screen  = get_current_screen();
		$is_main = $screen && 'post' === $screen->base
			&& ( ! editor42_has_block_editor() || editor42_post_type_wants_blocks( $screen->post_type ) );
	}

	if ( $is_main ) {
		return 'editor42' === $settings['mode'];
	}

	return ! empty( $settings['areas'] );
}

/**
 * Takes over wp_editor() instances: core renders the markup, we run the editor.
 *
 * @param array  $settings  wp_editor() settings.
 * @param string $editor_id Editor id.
 * @return array
 */
function editor42_editor_settings( $settings, $editor_id ) {
	if ( ! editor42_takes( $editor_id ) ) {
		return $settings;
	}

	editor42_editors( $editor_id, $settings );

	$settings['tinymce'] = false;

	return $settings;
}
add_filter( 'wp_editor_settings', 'editor42_editor_settings', 100, 2 );

/**
 * The distraction-free auto-expand script is written against the core editor's
 * DOM, so it goes wherever Editor42 runs the content field. Where core keeps
 * its own editor the stock behavior stays.
 *
 * @param bool $expand Core's decision.
 * @return bool
 */
function editor42_disable_editor_expand( $expand ) {
	return editor42_takes( 'content' ) ? false : $expand;
}
add_filter( 'wp_editor_expand', 'editor42_disable_editor_expand', 100 );

/**
 * Every toolbar button the configurator can offer: name => array( 'label',
 * 'plugin' => the bundled engine plugin it needs, 'kind' => 'select' for the
 * text dropdowns ). wplink, wpunlink, wpmedia, wp_more, wp_page and the image
 * tools are registered by the plugin's own scripts; the rest come from the
 * engine. Other plugins add buttons through the editor42_toolbar_buttons
 * filter and their engine plugin through editor42_external_plugins.
 *
 * @return array
 */
function editor42_toolbar_buttons() {
	$buttons = array(
		'undo'           => array( 'label' => __( 'Undo', 'editor42' ) ),
		'redo'           => array( 'label' => __( 'Redo', 'editor42' ) ),
		'blocks'         => array(
			'label' => __( 'Paragraph', 'editor42' ),
			'kind'  => 'select',
		),
		'bold'           => array( 'label' => __( 'Bold', 'editor42' ) ),
		'italic'         => array( 'label' => __( 'Italic', 'editor42' ) ),
		'underline'      => array( 'label' => __( 'Underline', 'editor42' ) ),
		'strikethrough'  => array( 'label' => __( 'Strikethrough', 'editor42' ) ),
		'alignleft'      => array( 'label' => __( 'Align left', 'editor42' ) ),
		'aligncenter'    => array( 'label' => __( 'Align center', 'editor42' ) ),
		'alignright'     => array( 'label' => __( 'Align right', 'editor42' ) ),
		'bullist'        => array(
			'label'  => __( 'Bulleted list', 'editor42' ),
			'plugin' => 'lists',
		),
		'numlist'        => array(
			'label'  => __( 'Numbered list', 'editor42' ),
			'plugin' => 'lists',
		),
		'outdent'        => array( 'label' => __( 'Outdent', 'editor42' ) ),
		'indent'         => array( 'label' => __( 'Indent', 'editor42' ) ),
		'blockquote'     => array( 'label' => __( 'Blockquote', 'editor42' ) ),
		'hr'             => array( 'label' => __( 'Horizontal rule', 'editor42' ) ),
		'wplink'         => array( 'label' => __( 'Insert/edit link', 'editor42' ) ),
		'wpunlink'       => array( 'label' => __( 'Remove link', 'editor42' ) ),
		'wpmedia'        => array( 'label' => __( 'Add Media', 'editor42' ) ),
		'image'          => array(
			'label'  => __( 'Image', 'editor42' ),
			'plugin' => 'image',
		),
		'media'          => array(
			'label'  => __( 'Media embed', 'editor42' ),
			'plugin' => 'media',
		),
		'table'          => array(
			'label'  => __( 'Table', 'editor42' ),
			'plugin' => 'table',
		),
		'emoticons'      => array(
			'label'  => __( 'Emojis', 'editor42' ),
			'plugin' => 'emoticons',
		),
		'charmap'        => array(
			'label'  => __( 'Special character', 'editor42' ),
			'plugin' => 'charmap',
		),
		'accordion'      => array(
			'label'  => __( 'Accordion', 'editor42' ),
			'plugin' => 'accordion',
		),
		'anchor'         => array(
			'label'  => __( 'Anchor', 'editor42' ),
			'plugin' => 'anchor',
		),
		'nonbreaking'    => array(
			'label'  => __( 'Nonbreaking space', 'editor42' ),
			'plugin' => 'nonbreaking',
		),
		'insertdatetime' => array(
			'label'  => __( 'Date/time', 'editor42' ),
			'plugin' => 'insertdatetime',
		),
		'wp_more'        => array( 'label' => __( 'Read more tag', 'editor42' ) ),
		'wp_page'        => array( 'label' => __( 'Page break', 'editor42' ) ),
		'forecolor'      => array( 'label' => __( 'Text color', 'editor42' ) ),
		'backcolor'      => array( 'label' => __( 'Background color', 'editor42' ) ),
		'removeformat'   => array( 'label' => __( 'Clear formatting', 'editor42' ) ),
		'searchreplace'  => array(
			'label'  => __( 'Find and replace', 'editor42' ),
			'plugin' => 'searchreplace',
		),
		'visualblocks'   => array(
			'label'  => __( 'Show blocks', 'editor42' ),
			'plugin' => 'visualblocks',
		),
		'visualchars'    => array(
			'label'  => __( 'Show invisible characters', 'editor42' ),
			'plugin' => 'visualchars',
		),
		'code'           => array(
			'label'  => __( 'Source code', 'editor42' ),
			'plugin' => 'code',
		),
		'fullscreen'     => array(
			'label'  => __( 'Fullscreen', 'editor42' ),
			'plugin' => 'fullscreen',
		),
	);

	/**
	 * Filters the toolbar button manifest.
	 *
	 * @param array $buttons name => array( 'label', 'plugin', 'kind' ).
	 */
	$buttons = apply_filters( 'editor42_toolbar_buttons', $buttons );

	$clean = array();
	foreach ( (array) $buttons as $name => $def ) {
		if ( ! preg_match( '/^[a-z][a-z0-9_-]*$/', (string) $name ) ) {
			continue;
		}
		$def            = is_array( $def ) ? $def : array( 'label' => (string) $def );
		$clean[ $name ] = array(
			'label'  => isset( $def['label'] ) ? (string) $def['label'] : $name,
			'plugin' => ! empty( $def['plugin'] ) ? preg_replace( '/[^a-z0-9_-]/i', '', (string) $def['plugin'] ) : '',
			'kind'   => isset( $def['kind'] ) && 'select' === $def['kind'] ? 'select' : 'button',
		);
	}

	return $clean;
}

/**
 * Engine plugins from outside this plugin: name => script URL, loaded through
 * the engine's external_plugins option. Third-party toolbar buttons register
 * their engine plugin here.
 *
 * @return array
 */
function editor42_external_plugins() {
	/**
	 * Filters the external engine plugins to load.
	 *
	 * @param array $plugins name => script URL.
	 */
	$plugins = apply_filters( 'editor42_external_plugins', array() );

	$clean = array();
	foreach ( (array) $plugins as $name => $url ) {
		if ( preg_match( '/^[a-z][a-z0-9_-]*$/i', (string) $name ) && is_string( $url ) && '' !== $url ) {
			$clean[ $name ] = esc_url_raw( $url );
		}
	}

	return $clean;
}

/**
 * The engine plugins a toolbar needs: the base set every editor loads plus
 * the plugin behind every button on the given rows. External plugins are
 * added by the engine itself from the external_plugins option.
 *
 * @param array $rows      Toolbar rows of button names.
 * @param bool  $with_menu True when the menubar is on: its menus reach every
 *                         bundled plugin, so all of them load.
 * @return string Space separated plugin names.
 */
function editor42_engine_plugins( $rows, $with_menu ) {
	// The word count lives in the status bar (on the post screen it stands in
	// for the counter under the editor). No autolink: WordPress embeds a bare
	// URL on its own line, and a link would be stored instead.
	$plugins  = array( 'advlist', 'help', 'wordcount' );
	$manifest = editor42_toolbar_buttons();
	$external = editor42_external_plugins();

	foreach ( $manifest as $name => $def ) {
		if ( '' === $def['plugin'] || isset( $external[ $def['plugin'] ] ) ) {
			continue;
		}
		$used = $with_menu;
		if ( ! $used ) {
			foreach ( $rows as $row ) {
				if ( in_array( $name, (array) $row, true ) ) {
					$used = true;
					break;
				}
			}
		}
		if ( $used ) {
			$plugins[] = $def['plugin'];
		}
	}

	return implode( ' ', array_unique( $plugins ) );
}

/**
 * The built-in preset layouts as rows of button names and separators. One
 * source for the engine toolbar and the configurator.
 *
 * @param string $preset Preset key.
 * @return array
 */
function editor42_preset_rows( $preset ) {
	// Add Media sits next to Image in both: the two ways in for a picture.
	if ( 'simple' === $preset ) {
		return array(
			array( 'undo', 'redo', '|', 'bold', 'italic', '|', 'bullist', 'numlist', '|', 'wplink', 'wpunlink', '|', 'wpmedia', 'image' ),
		);
	}

	// The pictures lead the first row, so they stay in view on the narrow
	// block, and Fullscreen closes it, as on the classic editor's own toolbar.
	return array(
		array( 'wpmedia', 'image', 'media', '|', 'bold', 'italic', 'underline', 'strikethrough', '|', 'blocks', '|', 'alignleft', 'aligncenter', 'alignright', '|', 'bullist', 'numlist', 'outdent', 'indent', '|', 'fullscreen' ),
		array( 'wplink', 'wpunlink', '|', 'table', 'emoticons', 'charmap', 'blockquote', 'hr', '|', 'forecolor', 'backcolor', '|', 'removeformat', '|', 'searchreplace', 'visualblocks', 'code', '|', 'wp_more', '|', 'undo', 'redo' ),
	);
}

/**
 * Toolbar rows as the engine takes them: one string per row.
 *
 * @param array $rows Rows of button names and separators.
 * @return array
 */
function editor42_toolbar_strings( $rows ) {
	return array_map(
		function ( $row ) {
			return implode( ' ', $row );
		},
		$rows
	);
}

/**
 * The engine init config shared by every instance. Plain data, encoded as JSON,
 * so numbers stay numbers and nested arrays stay arrays.
 *
 * @return array
 */
function editor42_engine_config() {
	// Alignment as the classic editor stored it: an inline style on text
	// blocks, the WordPress class on media. Both entries per format, or one
	// kind of alignment breaks. Strikethrough maps to <del>, as in classic.
	$text_blocks = 'p,h1,h2,h3,h4,h5,h6,td,th,div,ul,ol,li';
	$media       = 'img,table,figure';

	$formats = array();
	foreach ( array(
		'alignleft'   => 'left',
		'aligncenter' => 'center',
		'alignright'  => 'right',
	) as $name => $dir ) {
		$formats[ $name ] = array(
			array(
				'selector' => $text_blocks,
				'styles'   => array( 'textAlign' => $dir ),
			),
			array(
				'selector' => $media,
				'classes'  => $name,
			),
		);
	}
	$formats['alignnone']     = array(
		array(
			'selector' => $media,
			'classes'  => 'alignnone',
		),
	);
	$formats['strikethrough'] = array( 'inline' => 'del' );

	// The two presets follow the Editor42 documentation, adapted to WordPress:
	// the WordPress link dialog (wplink/wpunlink, no link plugin), Add Media
	// next to Image, classic heights (no autoresize). The plugin list follows
	// the toolbar (editor42_engine_plugins), so a lean toolbar loads lean.
	$presets = array(
		'simple' => array(),
		'full'   => array(
			'toolbar_mode'             => 'wrap',
			'image_advtab'             => true,
			'details_initial_state'    => 'expanded',
			'details_serialized_state' => 'collapsed',
		),
	);

	// A custom layout may use any bundled button, so it runs with the full preset's options.
	$presets['custom'] = $presets['full'];

	$settings = editor42_settings();
	$key      = isset( $presets[ $settings['preset'] ] ) ? $settings['preset'] : 'full';
	$preset   = $presets[ $key ];

	// The menubar is a setting of its own, on top of any preset. With it on,
	// every bundled tool is a menu entry away, so all the plugins load.
	$preset['menubar'] = ! empty( $settings['menubar'] ) ? 'edit view insert format tools table help' : false;

	$rows = ( 'custom' === $key && ! empty( $settings['layout'] ) )
		? $settings['layout']
		: editor42_preset_rows( $key );

	$preset['toolbar'] = editor42_toolbar_strings( $rows );
	$preset['plugins'] = editor42_engine_plugins( $rows, ! empty( $preset['menubar'] ) );

	$external = editor42_external_plugins();
	if ( $external ) {
		$preset['external_plugins'] = $external;
	}

	$config = array_merge(
		array(
			'browser_spellcheck' => true,
			'formats'            => $formats,

			// Where the engine's plugins, themes and skins are, and a cache
			// buster for every one of them, so a plugin update never runs a
			// browser's copy of the old engine.
			'base_url'           => EDITOR42_URL . 'assets/editor42',
			'suffix'             => '.min',
			'cache_suffix'       => '?ver=' . EDITOR42_VERSION,

			// A right-to-left site gets a right-to-left editor.
			'directionality'     => is_rtl() ? 'rtl' : 'ltr',

			// The unicode emoji set; the image set would load from a CDN.
			'emoticons_database' => 'emojis',

			// The Editor42 link in the status bar stays in wp-admin: on a front
			// end form (bbPress and friends) the site's visitors would see it.
			'branding'           => is_admin(),

			// The engine's grip in the status bar. The height is still the
			// editing area's (boot.js folds the grip into it); the Text tab
			// keeps the WordPress handle under the post editor.
			'resize'             => true,

			// The engine's own image dialog speaks figure + figcaption, the caption
			// boundary (assets/js/captions.js) folds that into [caption] on save.
			'image_caption'      => true,

			// WordPress stores absolute URLs and raw UTF-8 text; the engine
			// defaults (URL conversion, named entities) would change every save.
			'convert_urls'       => false,
			'relative_urls'      => false,
			'remove_script_host' => false,
			'entity_encoding'    => 'raw',
			// Self closing tags the XHTML way (<br />, <img />), what the classic
			// editor wrote into every post; a save must not restyle old content.
			'element_format'     => 'xhtml',

			// What the classic editor typed for you: markdown style shortcuts for
			// lists, headings from the second level down, blockquotes and code.
			'text_patterns'      => array(
				array(
					'start' => '* ',
					'cmd'   => 'InsertUnorderedList',
				),
				array(
					'start' => '- ',
					'cmd'   => 'InsertUnorderedList',
				),
				array(
					'start' => '1. ',
					'cmd'   => 'InsertOrderedList',
				),
				array(
					'start' => '1) ',
					'cmd'   => 'InsertOrderedList',
				),
				array(
					'start'  => '## ',
					'format' => 'h2',
				),
				array(
					'start'  => '### ',
					'format' => 'h3',
				),
				array(
					'start'  => '#### ',
					'format' => 'h4',
				),
				array(
					'start'  => '##### ',
					'format' => 'h5',
				),
				array(
					'start'  => '###### ',
					'format' => 'h6',
				),
				array(
					'start'  => '> ',
					'format' => 'blockquote',
				),
				array(
					'start'  => '`',
					'end'    => '`',
					'format' => 'code',
				),
			),

			// The theme's editor styles, as the classic editor loaded them, plus
			// our sheet for the WordPress classes and the preview blocks.
			'content_css'        => array_merge(
				function_exists( 'get_editor_stylesheets' ) ? get_editor_stylesheets() : array(),
				array( EDITOR42_URL . 'assets/css/content.css?ver=' . EDITOR42_VERSION )
			),
		),
		$preset
	);

	// Whatever the classic editor kept, this one keeps too: WordPress extends
	// TinyMCE's schema so <i> and <b> are never turned into <em>/<strong> or
	// dropped when empty (icon fonts), and <u>/<s> were kept empty as well.
	// Each rule names its attributes: a [*] rule would let event handlers
	// through, and they would run while the post is edited.
	$attrs                             = 'id|accesskey|class|dir|lang|style|tabindex|title|role|contenteditable|contextmenu|draggable|dropzone|hidden|spellcheck|translate|xml:lang';
	$config['extended_valid_elements'] = implode( ',', array( "i[$attrs]", "b[$attrs]", "u[$attrs]", "s[$attrs]" ) );

	// No <script> and no <style> block in the editor, for anyone: both are
	// dropped when a post is opened in Visual mode. The Text tab is WordPress's
	// own.
	if ( current_user_can( 'unfiltered_html' ) ) {
		// A user WordPress lets store any HTML keeps unsandboxed iframes, <object>
		// and <embed> as written, as in the classic editor. srcdoc, javascript:
		// and data: addresses and event handlers are still stripped.
		$config['sandbox_iframes']       = false;
		$config['convert_unsafe_embeds'] = false;
		$config['invalid_elements']      = 'script,style';
	} else {
		// WordPress strips iframes, objects and embeds on save for everyone else;
		// the editor refuses them up front, so what they see is what is stored.
		// Video and audio go through, and an embeddable link is stored as the
		// link on its own line (media.js), never as an iframe.
		$config['invalid_elements'] = 'script,style,iframe,object,embed';
	}

	/**
	 * Filters the Editor42 init config before it is passed to the engine.
	 *
	 * @param array $config Init options, JSON encoded for editor42.init().
	 */
	return apply_filters( 'editor42_engine_config', $config );
}

/**
 * Enqueues the boot script and styles whenever an editor is on the page.
 * Runs for wp-admin and the front end alike (bbPress and friends render
 * editors on the front end).
 */
function editor42_enqueue() {
	if ( wp_script_is( 'editor42-boot', 'enqueued' ) ) {
		return;
	}

	// wp.editor.autop / wp.editor.removep live in 'editor'; setUserSetting in 'utils'.
	wp_enqueue_script(
		'editor42-text',
		EDITOR42_URL . 'assets/js/text.js',
		array(),
		EDITOR42_VERSION,
		true
	);
	wp_enqueue_script(
		'editor42-captions',
		EDITOR42_URL . 'assets/js/captions.js',
		array(),
		EDITOR42_VERSION,
		true
	);
	wp_enqueue_script(
		'editor42-views',
		EDITOR42_URL . 'assets/js/views.js',
		array(),
		EDITOR42_VERSION,
		true
	);
	wp_enqueue_script(
		'editor42-media',
		EDITOR42_URL . 'assets/js/media.js',
		array( 'editor42-captions' ),
		EDITOR42_VERSION,
		true
	);
	wp_enqueue_script(
		'editor42-boot',
		EDITOR42_URL . 'assets/js/boot.js',
		array( 'editor42-text', 'editor42-captions', 'editor42-views', 'editor42-media', 'editor', 'utils' ),
		EDITOR42_VERSION,
		true
	);

	// The media library for the Add Media button and the image details dialog.
	// Admin only: front end editors (bbPress and friends) never had it.
	if ( is_admin() && function_exists( 'wp_enqueue_media' ) ) {
		wp_enqueue_media();
	}
	wp_enqueue_style(
		'editor42-admin',
		EDITOR42_URL . 'assets/css/editor.css',
		array(),
		EDITOR42_VERSION
	);
}
add_action( 'wp_enqueue_editor', 'editor42_enqueue' );

/**
 * The theme's global stylesheet for the editing frame of a classic screen (a
 * theme with a theme.json; block editor screens read the same from the
 * editor's own settings). Empty for a theme without one, and on ClassicPress.
 *
 * @return string
 */
function editor42_theme_styles() {
	if ( ! function_exists( 'wp_theme_has_theme_json' ) || ! wp_theme_has_theme_json() || ! function_exists( 'wp_get_global_stylesheet' ) ) {
		return '';
	}
	if ( function_exists( 'get_current_screen' ) ) {
		$screen = get_current_screen();
		if ( $screen && method_exists( $screen, 'is_block_editor' ) && $screen->is_block_editor() ) {
			return '';
		}
	}
	return (string) wp_get_global_stylesheet();
}

/**
 * Prints the per-page boot settings right before the footer scripts, when
 * every wp_editor() on the page has already registered itself.
 */
function editor42_print_settings() {
	$editors = editor42_editors();

	// An empty registry is fine: the classic widgets screen renders no editor
	// server side, and the dynamic wp.editor API still needs the config.
	if ( ! wp_script_is( 'editor42-boot', 'enqueued' ) ) {
		return;
	}

	$post         = get_post();
	$opt          = editor42_settings();
	$theme_styles = editor42_theme_styles();

	// The theme's font faces go with its stylesheet: WordPress prints them in
	// the site's head only, and the editing frame is a document of its own.
	if ( '' !== $theme_styles && is_admin() && function_exists( 'wp_print_font_faces' ) ) {
		wp_print_font_faces();
	}

	$settings = array(
		'engineUrl'     => EDITOR42_URL . 'assets/editor42/editor42.min.js?ver=' . EDITOR42_VERSION,
		'themeStyles'   => $theme_styles,
		'rich'          => user_can_richedit(),
		'areas'         => ! empty( $opt['areas'] ),
		// Pasted and dropped pictures go to the media library, so only for users who may upload there.
		'upload'        => is_admin() && current_user_can( 'upload_files' ),
		'config'        => editor42_engine_config(),
		// The lean toolbar, for editors rendered with the classic teeny setting.
		'toolbarSimple' => editor42_toolbar_strings( editor42_preset_rows( 'simple' ) ),
		'editors'       => $editors,
		'view'          => array(
			'ajaxUrl' => admin_url( 'admin-ajax.php' ),
			'postId'  => $post ? $post->ID : 0,
			'labels'  => array(
				'more'     => __( 'Read more', 'editor42' ),
				'nextpage' => __( 'Page break', 'editor42' ),
				'gallery'  => __( 'Gallery', 'editor42' ),
				'playlist' => __( 'Playlist', 'editor42' ),
				'video'    => __( 'Video', 'editor42' ),
				'audio'    => __( 'Audio', 'editor42' ),
				'embed'    => __( 'Embed', 'editor42' ),
			),
		),
		'strings'       => array(
			'visual'        => __( 'Visual', 'editor42' ),
			'text'          => __( 'Text', 'editor42' ),
			'engineFailed'  => __( 'Editor42 could not load its editor. The text editor is shown instead.', 'editor42' ),
			'uploadFailed'  => __( 'The picture could not be uploaded.', 'editor42' ),
			// The buttons and shortcuts the plugin adds to the editor.
			'insertLink'    => __( 'Insert/edit link', 'editor42' ),
			'removeLink'    => __( 'Remove link', 'editor42' ),
			'strikethrough' => __( 'Strikethrough', 'editor42' ),
			'inlineCode'    => __( 'Inline code', 'editor42' ),
			'addMedia'      => __( 'Add Media', 'editor42' ),
			'readMore'      => __( 'Insert Read More tag', 'editor42' ),
			'pageBreak'     => __( 'Insert Page Break tag', 'editor42' ),
			'editImage'     => __( 'Edit image', 'editor42' ),
			'removeImage'   => __( 'Remove image', 'editor42' ),
		),
	);

	wp_add_inline_script(
		'editor42-boot',
		'window.editor42wpSettings = ' . wp_json_encode( $settings ) . ';',
		'before'
	);
}
// Core runs its deferred editor enqueue at priority 1 of these hooks and the
// queued footer scripts print at 20, this sits in between.
add_action( 'admin_print_footer_scripts', 'editor42_print_settings', 2 );
add_action( 'wp_print_footer_scripts', 'editor42_print_settings', 2 );
// The Customizer prints its footer through its own hook; text widgets live there too.
add_action( 'customize_controls_print_footer_scripts', 'editor42_print_settings', 2 );
