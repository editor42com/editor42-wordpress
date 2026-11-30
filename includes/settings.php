<?php
/**
 * Plugin settings: where Editor42 runs, whether the menubar shows, and which
 * toolbar the editor gets.
 *
 * Stored as one option, editor42_settings. The layout version rides along so
 * future plugin updates can migrate saved layouts (the toolbar configurator
 * builds on this in its own screen section).
 *
 * @package Editor42
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Bumped when a plugin update needs to touch saved layouts. The steps in
// editor42_migrate_layout() carry a saved layout from its version to this one.
define( 'EDITOR42_LAYOUT_VERSION', 1 );

/**
 * Whether this install has the block editor at all. ClassicPress ships without
 * it, and so does any install old enough to miss register_block_type.
 *
 * @return bool
 */
function editor42_has_block_editor() {
	return function_exists( 'register_block_type' ) && ! function_exists( 'classicpress_version' );
}

/**
 * Current settings with defaults applied and the layout migrated.
 *
 * Keys: mode ('editor42' replaces the block editor, 'stock' keeps it; without
 * a block editor it is always 'editor42'), areas (Editor42 in every other
 * classic editor area too: product descriptions, text widgets, plugin fields),
 * menubar (above the classic editor's toolbar; blocks never show it), preset
 * ('full' and 'simple' follow the built-in preset, 'custom' the saved layout).
 *
 * @return array
 */
function editor42_settings() {
	$defaults = array(
		'mode'    => 'stock',
		'areas'   => true,
		'menubar' => true,
		'preset'  => 'full',
		'layout'  => array(),
		'version' => EDITOR42_LAYOUT_VERSION,
	);

	$saved    = get_option( 'editor42_settings', array() );
	$saved    = is_array( $saved ) ? $saved : array();
	$settings = array_merge( $defaults, $saved );

	// Forced rather than defaulted: a stored 'stock' must not leave a site
	// without a block editor with no editor at all.
	if ( ! editor42_has_block_editor() ) {
		$settings['mode'] = 'editor42';
	}

	return editor42_migrate_layout( $settings );
}

/**
 * Layout migration between plugin versions. A saved layout is the user's and
 * is never overwritten; a new button just appears in the palette, and the
 * built-in presets reach a user only on an explicit reset. A release that must
 * place a button onto saved layouts adds a step here, for example
 *
 *     2 => array( array( 'button' => 'newthing', 'after' => 'image', 'row' => 1 ) ),
 *
 * and bumps EDITOR42_LAYOUT_VERSION. Steps run in memory on every read and are
 * written back on the next save, so an update never writes on its own.
 *
 * @param array $settings Settings with defaults applied.
 * @return array
 */
function editor42_migrate_layout( $settings ) {
	$steps = array();

	$from = (int) $settings['version'];

	if ( $from >= EDITOR42_LAYOUT_VERSION ) {
		return $settings;
	}

	for ( $v = $from + 1; $v <= EDITOR42_LAYOUT_VERSION; $v++ ) {
		if ( empty( $steps[ $v ] ) || empty( $settings['layout'] ) ) {
			continue;
		}
		foreach ( $steps[ $v ] as $add ) {
			$row = isset( $add['row'] ) ? (int) $add['row'] : 0;
			if ( ! isset( $settings['layout'][ $row ] ) ) {
				continue;
			}
			$pos = isset( $add['after'] ) ? array_search( $add['after'], $settings['layout'][ $row ], true ) : false;
			if ( false === $pos ) {
				$settings['layout'][ $row ][] = $add['button'];
			} else {
				array_splice( $settings['layout'][ $row ], $pos + 1, 0, array( $add['button'] ) );
			}
		}
	}

	$settings['version'] = EDITOR42_LAYOUT_VERSION;

	return $settings;
}

/**
 * Sanitizes the settings on save.
 *
 * @param mixed $input Raw option value.
 * @return array
 */
function editor42_sanitize_settings( $input ) {
	$current = editor42_settings();

	if ( ! is_array( $input ) ) {
		return $current;
	}

	$mode = isset( $input['mode'] ) ? $input['mode'] : $current['mode'];
	if ( ! in_array( $mode, array( 'editor42', 'stock' ), true ) ) {
		$mode = $current['mode'];
	}

	$preset = isset( $input['preset'] ) ? $input['preset'] : $current['preset'];
	if ( ! in_array( $preset, array( 'simple', 'full', 'custom' ), true ) ) {
		$preset = 'full';
	}

	// The screen posts the layout as JSON. On the option's very first save
	// WordPress runs this callback twice, the second time on the clean array.
	$layout = $current['layout'];
	if ( isset( $input['layout_json'] ) && '' !== $input['layout_json'] ) {
		$layout = editor42_sanitize_layout( $input['layout_json'] );
	} elseif ( isset( $input['layout'] ) && is_array( $input['layout'] ) ) {
		$layout = editor42_sanitize_layout( $input['layout'] );
	}

	// A preset is stored as the preset, not a frozen copy, so an update can
	// improve it. A custom layout that equals a preset is that preset.
	if ( 'custom' === $preset ) {
		foreach ( array( 'full', 'simple' ) as $name ) {
			if ( editor42_preset_rows( $name ) === $layout ) {
				$preset = $name;
				break;
			}
		}
	}
	if ( 'custom' !== $preset ) {
		$layout = array();
	} elseif ( empty( $layout ) ) {
		$preset = 'full';
	}

	return array(
		'mode'    => $mode,
		// Checkboxes post nothing when unchecked, so absence means off.
		'areas'   => ! empty( $input['areas'] ),
		'menubar' => ! empty( $input['menubar'] ),
		'preset'  => $preset,
		'layout'  => $layout,
		'version' => EDITOR42_LAYOUT_VERSION,
	);
}

/**
 * Validates a layout: rows of known button names and separators. Takes the
 * JSON the screen posts, or rows already decoded.
 *
 * @param string|array $rows Posted JSON string, or rows.
 * @return array Rows, or an empty array when the input is not usable.
 */
function editor42_sanitize_layout( $rows ) {
	// Already unslashed: options.php does that before it hands the value over.
	if ( is_string( $rows ) ) {
		$rows = json_decode( $rows, true );
	}

	if ( ! is_array( $rows ) ) {
		return array();
	}

	$known = editor42_toolbar_buttons();
	$clean = array();

	foreach ( array_slice( $rows, 0, 4 ) as $row ) {
		if ( ! is_array( $row ) ) {
			continue;
		}
		$names = array();
		foreach ( $row as $name ) {
			if ( '|' === $name || ( is_string( $name ) && isset( $known[ $name ] ) ) ) {
				$names[] = (string) $name;
			}
		}
		if ( $names ) {
			$clean[] = $names;
		}
	}

	return $clean;
}

/**
 * Registers the setting and the options screen.
 */
function editor42_settings_init() {
	register_setting(
		'editor42',
		'editor42_settings',
		array(
			'type'              => 'array',
			'sanitize_callback' => 'editor42_sanitize_settings',
			'default'           => array(),
		)
	);
}
add_action( 'admin_init', 'editor42_settings_init' );

/**
 * Adds Settings > Editor42.
 */
function editor42_settings_menu() {
	add_options_page(
		__( 'Editor42', 'editor42' ),
		__( 'Editor42', 'editor42' ),
		'manage_options',
		'editor42',
		'editor42_settings_page'
	);
}
add_action( 'admin_menu', 'editor42_settings_menu' );

/**
 * Renders the options screen.
 */
function editor42_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}

	$settings  = editor42_settings();
	$has_block = editor42_has_block_editor();
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'Editor42', 'editor42' ); ?></h1>
		<form method="post" action="options.php">
			<?php settings_fields( 'editor42' ); ?>
			<table class="form-table" role="presentation">
				<?php // Without a block editor there is nothing to choose: Editor42 is the editor. ?>
				<?php if ( $has_block ) : ?>
				<tr>
					<th scope="row"><?php esc_html_e( 'Default editor', 'editor42' ); ?></th>
					<td>
						<fieldset>
							<legend class="screen-reader-text"><?php esc_html_e( 'Default editor', 'editor42' ); ?></legend>
							<label>
								<input type="radio" name="editor42_settings[mode]" value="editor42" <?php checked( 'editor42', $settings['mode'] ); ?> />
								<?php esc_html_e( 'Editor42 as the main editor', 'editor42' ); ?>
							</label>
							<br />
							<label>
								<input type="radio" name="editor42_settings[mode]" value="stock" <?php checked( 'stock', $settings['mode'] ); ?> />
								<?php esc_html_e( 'Only a Gutenberg block', 'editor42' ); ?>
							</label>
							<p class="description"><?php esc_html_e( 'Start by testing the Gutenberg block and switch fully to Editor42 when you are ready.', 'editor42' ); ?></p>
						</fieldset>
					</td>
				</tr>
				<?php endif; ?>
				<tr>
					<th scope="row"><?php esc_html_e( 'Classic editor areas', 'editor42' ); ?></th>
					<td>
						<label>
							<input type="checkbox" name="editor42_settings[areas]" value="1" <?php checked( ! empty( $settings['areas'] ) ); ?> />
							<?php esc_html_e( 'Use Editor42 outside posts and pages', 'editor42' ); ?>
						</label>
						<p class="description">
							<?php
							// Without a block editor the content field of every post type is a
							// main editor, so only the other fields are left for this box.
							if ( $has_block ) {
								esc_html_e( 'Product descriptions, custom post types without block support, text widgets and other plugin fields that render a classic editor.', 'editor42' );
							} else {
								esc_html_e( 'Text widgets and other plugin fields that render a classic editor.', 'editor42' );
							}
							?>
						</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Menubar', 'editor42' ); ?></th>
					<td>
						<label>
							<input type="checkbox" name="editor42_settings[menubar]" value="1" <?php checked( ! empty( $settings['menubar'] ) ); ?> />
							<?php esc_html_e( 'Show the menubar above the toolbar', 'editor42' ); ?>
						</label>
						<p class="description"><?php esc_html_e( 'Edit, View, Insert, Format, Tools, Table and Help. Every bundled tool is reachable from the menus, so the editor loads all of its plugins while the menubar is on.', 'editor42' ); ?></p>
					</td>
				</tr>
			</table>

			<?php // The toolbar builder (assets/js/config-screen.js) renders itself in here. ?>
			<div id="editor42-toolbar-config"></div>

			<input type="hidden" id="editor42-preset-field" name="editor42_settings[preset]" value="<?php echo esc_attr( $settings['preset'] ); ?>" />
			<input type="hidden" id="editor42-layout-field" name="editor42_settings[layout_json]" value="" />
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}

/**
 * Enqueues the configurator assets on our settings screen only.
 *
 * @param string $hook Current admin page hook.
 */
function editor42_settings_assets( $hook ) {
	if ( 'settings_page_editor42' !== $hook ) {
		return;
	}

	// The builder draws the toolbar with the engine's skin and reads the icons
	// from a headless instance, so it needs the editor stack. It is shared with
	// the other Editor42 modules; config-screen.js is the WordPress part.
	editor42_enqueue();
	wp_enqueue_style( 'editor42-skin', EDITOR42_URL . 'assets/editor42/skins/ui/oxide/skin.min.css', array(), EDITOR42_VERSION );
	wp_enqueue_style( 'editor42-toolbar-builder', EDITOR42_URL . 'assets/css/toolbar-builder.css', array( 'editor42-skin' ), EDITOR42_VERSION );
	wp_enqueue_script( 'editor42-toolbar-builder', EDITOR42_URL . 'assets/js/toolbar-builder.js', array(), EDITOR42_VERSION, true );
	wp_enqueue_script( 'editor42-config', EDITOR42_URL . 'assets/js/config-screen.js', array( 'editor42-boot', 'editor42-toolbar-builder' ), EDITOR42_VERSION, true );

	$settings = editor42_settings();
	$manifest = editor42_toolbar_buttons();
	$all_rows = array( array_keys( $manifest ) );

	wp_add_inline_script(
		'editor42-config',
		'window.editor42ConfigScreen = ' . wp_json_encode(
			array(
				'buttons'         => $manifest,
				'preset'          => $settings['preset'],
				'layout'          => ( 'custom' === $settings['preset'] && ! empty( $settings['layout'] ) ) ? $settings['layout'] : editor42_preset_rows( $settings['preset'] ),
				'presets'         => array(
					'simple' => editor42_preset_rows( 'simple' ),
					'full'   => editor42_preset_rows( 'full' ),
				),
				'maxRows'         => 4,
				'plugins'         => editor42_engine_plugins( $all_rows, true ),
				'externalPlugins' => editor42_external_plugins(),
				// The builder's texts (it has the English built in; these are the translated ones).
				'strings'         => array(
					'availableButtons' => __( 'Available buttons', 'editor42' ),
					'yourToolbar'      => __( 'Your toolbar', 'editor42' ),
					'separator'        => __( 'Separator', 'editor42' ),
					'removeLine'       => __( 'Remove this line', 'editor42' ),
					'moveLine'         => __( 'Move this line: drag it, or press the up and down arrow keys', 'editor42' ),
					'dropHere'         => __( 'Drop buttons here', 'editor42' ),
					'addLine'          => __( 'Add line', 'editor42' ),
					'loadPreset'       => __( 'Load preset:', 'editor42' ),
					'presetSimple'     => __( 'Simple', 'editor42' ),
					'presetFull'       => __( 'Full-featured', 'editor42' ),
					'keyboardHelp'     => __( 'Keyboard: on a toolbar button, the left and right arrows reorder it, up and down move it between lines and the available buttons, Delete takes it off, and the | key adds a separator after it. On a line handle, up and down move the line.', 'editor42' ),
					// What a screen reader hears after a move.
					/* translators: 1: button name, 2: line number, 3: position in the line */
					'movedToLine'      => __( '%1$s: line %2$s, position %3$s', 'editor42' ),
					/* translators: %s: button name */
					'movedToPalette'   => __( '%s: among the available buttons', 'editor42' ),
					/* translators: %s: line number */
					'lineMoved'        => __( 'Line moved to position %s', 'editor42' ),
					/* translators: %s: line number */
					'lineAdded'        => __( 'Line %s added', 'editor42' ),
					/* translators: %s: line number */
					'lineRemoved'      => __( 'Line %s removed', 'editor42' ),
					/* translators: %s: button name */
					'separatorAdded'   => __( 'Separator added after %s', 'editor42' ),
				),
			)
		) . ';',
		'before'
	);
}
add_action( 'admin_enqueue_scripts', 'editor42_settings_assets' );
