# إزالة النظام بالكامل وإرجاع الرصيد اليومي إلى Limit Bytes Total كما كان
/system scheduler remove [find where name="mq-scheduler"]
/ip firewall mangle remove [find where comment="mq-slow"]
/queue tree remove [find where comment="mq-slow"]
/queue type remove [find where name="mq-slow-up"]
/queue type remove [find where name="mq-slow-down"]
/ip firewall address-list remove [find where list="mq-slow"]
/ip firewall address-list remove [find where list="mq-req"]
:foreach hu in=[/ip hotspot user find where comment~"quota=[1-9]"] do={
  :do {
    :local c [:tostr [/ip hotspot user get $hu comment]]
    :local p ([:find $c "|quota="] + 7)
    :local e [:find $c "|" ($p - 1)]
    :local mb [:tonum [:pick $c $p $e]]
    /ip hotspot user set $hu limit-bytes-total=($mb * 1048576)
  } on-error={}
}
:foreach s in={"mq-tick";"mq-check";"mq-config";"mq-state"} do={
  /system script remove [find where name=$s]
}
:put "Removed. Re-enable the FastTrack rule from IP > Firewall if you want it back."
