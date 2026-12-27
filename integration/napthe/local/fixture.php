<?php
// Local fixtures live only in this PHP process. They never use the website DB.
require '/app/snapshot.php';
$input = json_decode(file_get_contents('/app/input.json'), true, 512, JSON_THROW_ON_ERROR);
$key = $input['key'];
$body = $input['body'];
if (!hash_equals(hash_hmac('sha256', 'request:' . $body, $key), $input['signature'])) {
    blStop(403);
}
$request = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
$db = new PDO('sqlite::memory:');
$db->exec("CREATE TABLE wallet_orders_naptien (id TEXT,order_code,user_id TEXT,net_amount,fees,pay_amount,paygate_code,payment_trans_id,status);
    CREATE TABLE wallet_history(id,user_id,sotienthaydoi,order_code,type,type_money);
    CREATE TABLE paygates_logs(payment_trans_id,bank_code,pay_amount);
    INSERT INTO wallet_orders_naptien VALUES ('1','D001','7',1000000,2000,1002000,'DEMO','','pending');");
$state = $input['scenario'];
if ($state !== 'pending') {
    $db->exec("UPDATE wallet_orders_naptien SET payment_trans_id='TEST-01', status='completed';
        INSERT INTO paygates_logs VALUES ('TEST-01','DEMO',1002000)");
    if ($state !== 'missing') {
        $recipient = $state === 'wrongWallet' ? 9 : 7;
        $amount = $state === 'short' ? 100000 : 1000000;
        $db->prepare("INSERT INTO wallet_history VALUES (1,?,?,'D001','deposit','+')")->execute([$recipient,$amount]);
    }
}
$data = blSnapshot($db, $key, '7', $request['order'], $request['ticket']);
$json = json_encode($data, JSON_THROW_ON_ERROR);
echo json_encode(['payload'=>$json, 'signature'=>hash_hmac('sha256','response:'.$request['nonce'].':'.$json,$key)]);
