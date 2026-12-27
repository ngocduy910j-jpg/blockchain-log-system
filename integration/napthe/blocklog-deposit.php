<?php
// Standalone endpoint for the existing site. No payment controllers or session bootstrap.
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function blStop($status) {
    http_response_code($status);
    echo '{"error":"unavailable"}';
    exit;
}

function blQuery($db, $sql, $args) {
    $stmt = $db->prepare($sql);
    $stmt->execute($args);
    return $stmt->fetchAll(PDO::FETCH_ASSOC);
}

function blSnapshot($db, $key, $testUser, $code, $ticket) {
    $fields = 'id, order_code, user_id, net_amount, fees, pay_amount, paygate_code, payment_trans_id, status';
    if ($ticket === '') {
        $rows = blQuery($db, "SELECT $fields FROM wallet_orders_naptien WHERE order_code = ? AND user_id = ? LIMIT 2", [$code, $testUser]);
        if (count($rows) !== 1 || $rows[0]['order_code'] !== $code) return null;
    } else {
        // Pin subsequent reads to the same row even if the owner or order code changed.
        $parts = explode('.', $ticket, 2);
        if (count($parts) !== 2 || !preg_match('/^[0-9]+$/D', $parts[0]) ||
            !hash_equals(hash_hmac('sha256', "row:$testUser:$code:$parts[0]", $key), $parts[1])) {
            blStop(403);
        }
        $rows = blQuery($db, "SELECT $fields FROM wallet_orders_naptien WHERE id = ?", [$parts[0]]);
        if (!$rows) return ['missing' => true];
    }
    $row = $rows[0];
    $id = $row['id'];
    $alias = static function ($kind, $value) use ($key) {
        return substr(hash_hmac('sha256', "$kind:$value", $key), 0, 16);
    };
    $credits = blQuery($db, "SELECT user_id, sotienthaydoi FROM wallet_history
        WHERE order_code = ? AND type = 'deposit' AND type_money = '+' ORDER BY id LIMIT 2", [$code]);
    $tx = (string)$row['payment_trans_id'];
    $payments = $tx === '' ? [] : blQuery($db, "SELECT pay_amount FROM paygates_logs
        WHERE payment_trans_id = ? AND bank_code = ? LIMIT 2", [$tx, $row['paygate_code']]);
    return [
        'ticket' => $id . '.' . hash_hmac('sha256', "row:$testUser:$code:$id", $key),
        'order' => (string)$row['order_code'], 'owner' => $alias('wallet', $row['user_id']),
        'net' => (string)$row['net_amount'], 'fees' => (string)($row['fees'] ?? 0),
        'gross' => (string)$row['pay_amount'], 'status' => (string)$row['status'],
        'gateway' => (string)$row['paygate_code'], 'tx' => $tx === '' ? null : $alias('tx', $tx),
        'payments' => array_map(static function ($p) { return (string)$p['pay_amount']; }, $payments),
        'credits' => array_map(static function ($c) use ($alias) {
            return ['wallet' => $alias('wallet', $c['user_id']), 'amount' => (string)$c['sotienthaydoi']];
        }, $credits)
    ];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') blStop(405);
try {
    require_once __DIR__ . '/vendor/autoload.php';
    Dotenv\Dotenv::createImmutable(__DIR__)->load();
    $key = $_ENV['BLOCKLOG_SHARED_KEY'] ?? '';
    $uid = $_ENV['BLOCKLOG_TEST_USER_ID'] ?? '';
    if (!preg_match('/^[0-9a-f]{64}$/D', $key) || !preg_match('/^[1-9][0-9]*$/D', $uid)) blStop(503);
    $body = file_get_contents('php://input', false, null, 0, 1025);
    $signature = $_SERVER['HTTP_X_BLOCKLOG_SIGNATURE'] ?? '';
    if (strlen($body) > 1024 || !hash_equals(hash_hmac('sha256', 'request:' . $body, $key), $signature)) blStop(403);
    $request = json_decode($body, true);
    if (!is_int($request['time'] ?? null) || abs(time() - $request['time']) > 90 ||
        !preg_match('/^[A-Za-z0-9_-]{1,50}$/D', $request['order'] ?? '') ||
        !preg_match('/^[a-f0-9]{32}$/D', $request['nonce'] ?? '')) blStop(400);
    $dsn = 'mysql:host=' . $_ENV['DB_HOST'] . ';dbname=' . $_ENV['DB_DATABASE'] . ';charset=utf8mb4';
    $db = new PDO($dsn, $_ENV['BLOCKLOG_DB_USER'] ?? $_ENV['DB_USERNAME'],
        $_ENV['BLOCKLOG_DB_PASSWORD'] ?? $_ENV['DB_PASSWORD'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]);
    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->exec('START TRANSACTION READ ONLY');
    $data = blSnapshot($db, $key, $uid, $request['order'], $request['ticket'] ?? '');
    $db->exec('COMMIT');
    $json = json_encode($data, JSON_THROW_ON_ERROR);
    header('X-BlockLog-Signature: ' . hash_hmac('sha256', 'response:' . $request['nonce'] . ':' . $json, $key));
    echo $json;
} catch (Throwable $e) {
    blStop(500);
}
