# ================= الإعدادات: عدّل هنا قبل التركيب =================
# ساعة تجديد الرصيد بنظام 24 ساعة: 22 = العاشرة مساءً ، 10 = العاشرة صباحاً
:local resetHour 22
:local resetMinute 0
# السرعة بعد انتهاء الرصيد
:local slowSpeed "128k"
# المنطقة الزمنية
:local timeZone "Africa/Cairo"
# yes = حوّل أي مستخدم عليه Limit Bytes Total حالياً إلى رصيد يومي بنفس القيمة
:local convertOldLimits "yes"
# ====================================================================

:put "1/6 remove previous version"
/system scheduler remove [find where name="mq-scheduler"]
/ip firewall mangle remove [find where comment="mq-slow"]
/queue tree remove [find where comment="mq-slow"]
/queue type remove [find where name="mq-slow-up"]
/queue type remove [find where name="mq-slow-down"]
/system script remove [find where name="mq-tick"]
/system script remove [find where name="mq-check"]
/system script remove [find where name="mq-config"]

:put "2/6 clock"
/system clock set time-zone-name=$timeZone
:do { [[:parse "/system ntp client set enabled=yes servers=pool.ntp.org"]] } on-error={
  :do { [[:parse "/system ntp client set enabled=yes server-dns-names=pool.ntp.org"]] } on-error={
    :put "   NTP was not configured automatically, set it from System > NTP/SNTP Client"
  }
}

:put "3/6 scripts"
/system script add name="mq-config" policy=read,write,policy,test source=(":global MQcfgHour " . $resetHour . "\r\n:global MQcfgMinute " . $resetMinute . "\r\n")
:if ([:len [/system script find where name="mq-state"]] = 0) do={
  /system script add name="mq-state" policy=read source=""
}
