<?php
/**
 * Plugin Name:       Editor42
 * Plugin URI:        https://editor42.com/docs/install/wordpress
 * Description:       Editor42 - up-to-date fork of TinyMCE (MIT): a free-form rich text block for the block editor, the full classic editing screen, or both.
 * Version:           1.0.1
 * Requires at least: 6.2
 * Requires PHP:      7.0
 * Author:            Editor42
 * Author URI:        https://editor42.com/
 * License:           MIT
 * License URI:       https://opensource.org/licenses/MIT
 * Text Domain:       editor42
 *
 * @package Editor42
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'EDITOR42_VERSION', '1.0.1' );
define( 'EDITOR42_FILE', __FILE__ );
define( 'EDITOR42_DIR', plugin_dir_path( __FILE__ ) );
define( 'EDITOR42_URL', plugin_dir_url( __FILE__ ) );

require EDITOR42_DIR . 'includes/settings.php';
require EDITOR42_DIR . 'includes/block-editor.php';
require EDITOR42_DIR . 'includes/editor.php';
require EDITOR42_DIR . 'includes/block.php';
