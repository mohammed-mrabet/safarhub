<?php

use Symfony\Component\Dotenv\Dotenv;

require dirname(__DIR__).'/vendor/autoload.php';

(new Dotenv())->bootEnv(dirname(__DIR__).'/.env');

// A throw-away RSA key pair plays the role of the gateway in tests:
// tests sign tokens with the private key, the app verifies with the public one.
$keyDir = dirname(__DIR__).'/var/test-keys';
if (!is_file($keyDir.'/private.pem')) {
    @mkdir($keyDir, 0700, true);
    $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
    openssl_pkey_export($key, $privatePem);
    file_put_contents($keyDir.'/private.pem', $privatePem);
    file_put_contents($keyDir.'/public.pem', openssl_pkey_get_details($key)['key']);
}
$_SERVER['JWT_PUBLIC_KEY'] = $_ENV['JWT_PUBLIC_KEY'] = (string) file_get_contents($keyDir.'/public.pem');
putenv('JWT_PUBLIC_KEY='.$_SERVER['JWT_PUBLIC_KEY']);
