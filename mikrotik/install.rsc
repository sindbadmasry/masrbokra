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
/system script add name="mq-tick" policy=read,write,policy,test source="# mq-tick: runs every 30 seconds from the scheduler \"mq-scheduler\"\r\
    \n:global MQcfgHour\r\
    \n:global MQcfgMinute\r\
    \n:global MQuse\r\
    \n:global MQlast\r\
    \n:global MQperiod\r\
    \n:global MQcount\r\
    \n:global MQlock\r\
    \n:local vRun true\r\
    \n:if ([:typeof \$MQlock] = \"num\") do={\r\
    \n  :if (\$MQlock > 0) do={\r\
    \n    :set MQlock (\$MQlock - 1)\r\
    \n    :set vRun false\r\
    \n  }\r\
    \n}\r\
    \n:if (\$vRun) do={\r\
    \n  :set MQlock 6\r\
    \n  :do {\r\
    \n    /system script run mq-config\r\
    \n    :local fTag do={\r\
    \n      :local vS [:tostr \$1]\r\
    \n      :local vKey (\"|\" . \$2 . \"=\")\r\
    \n      :local vP [:find \$vS \$vKey]\r\
    \n      :if ([:typeof \$vP] != \"num\") do={ :return \"\" }\r\
    \n      :local vB (\$vP + [:len \$vKey])\r\
    \n      :local vE [:find \$vS \"|\" (\$vB - 1)]\r\
    \n      :if ([:typeof \$vE] != \"num\") do={ :set vE [:len \$vS] }\r\
    \n      :return [:pick \$vS \$vB \$vE]\r\
    \n    }\r\
    \n    # day number from \"2027-01-31\" (v7) or \"jan/31/2027\" (v6), 0 when unreadable\r\
    \n    :local fDay do={\r\
    \n      :local vD [:tostr \$1]\r\
    \n      :local vY 0\r\
    \n      :local vM 0\r\
    \n      :local vN 0\r\
    \n      :if ([:pick \$vD 4 5] = \"-\") do={\r\
    \n        :set vY [:tonum [:pick \$vD 0 4]]\r\
    \n        :set vM ([:tonum (\"1\" . [:pick \$vD 5 7])] - 100)\r\
    \n        :set vN ([:tonum (\"1\" . [:pick \$vD 8 10])] - 100)\r\
    \n      } else={\r\
    \n        :if ([:pick \$vD 3 4] != \"/\") do={ :return 0 }\r\
    \n        :set vY [:tonum [:pick \$vD 7 11]]\r\
    \n        :set vM (([:find \"janfebmaraprmayjunjulaugsepoctnovdec\" [:pick \$vD 0 3]] / 3) + 1)\r\
    \n        :set vN ([:tonum (\"1\" . [:pick \$vD 4 6])] - 100)\r\
    \n      }\r\
    \n      :if (\$vY < 2025) do={ :return 0 }\r\
    \n      :if (\$vM < 3) do={\r\
    \n        :set vY (\$vY - 1)\r\
    \n        :set vM (\$vM + 12)\r\
    \n      }\r\
    \n      :return ((365 * \$vY) + (\$vY / 4) - (\$vY / 100) + (\$vY / 400) + (((153 * (\$vM - 3)) + 2) / 5) + \$vN)\r\
    \n    }\r\
    \n    :local vFirst false\r\
    \n    :local vSave false\r\
    \n    :local vBaseline false\r\
    \n    # after a reboot: load the saved usage\r\
    \n    :if ([:typeof \$MQuse] != \"array\") do={\r\
    \n      :set vFirst true\r\
    \n      :set MQuse [:toarray \"\"]\r\
    \n      :set MQlast [:toarray \"\"]\r\
    \n      :set MQperiod 0\r\
    \n      :set MQcount 0\r\
    \n      :local vTxt [:tostr [/system script get [find name=\"mq-state\"] source]]\r\
    \n      :if ([:len \$vTxt] < 3) do={ :set vBaseline true }\r\
    \n      :local vPos 0\r\
    \n      :while (\$vPos < [:len \$vTxt]) do={\r\
    \n        :local vEnd [:find \$vTxt \";\" \$vPos]\r\
    \n        :if ([:typeof \$vEnd] != \"num\") do={ :set vEnd [:len \$vTxt] }\r\
    \n        :local vItem [:pick \$vTxt \$vPos \$vEnd]\r\
    \n        :local vGap [:find \$vItem \" \"]\r\
    \n        :if ([:typeof \$vGap] = \"num\") do={\r\
    \n          :local vNum [:tonum [:pick \$vItem 0 \$vGap]]\r\
    \n          :local vNam [:pick \$vItem (\$vGap + 1) [:len \$vItem]]\r\
    \n          :if (\$vNam = \"=period\") do={ :set MQperiod \$vNum } else={ :set (\$MQuse->(\"u\" . \$vNam)) \$vNum }\r\
    \n        }\r\
    \n        :set vPos (\$vEnd + 1)\r\
    \n      }\r\
    \n    }\r\
    \n    # daily reset. Catches up when the router was off at the reset time\r\
    \n    :local vToday [\$fDay [/system clock get date]]\r\
    \n    :if (\$vToday > 0) do={\r\
    \n      :local vT [:tostr [/system clock get time]]\r\
    \n      :local vMin ((([:tonum (\"1\" . [:pick \$vT 0 2])] - 100) * 60) + ([:tonum (\"1\" . [:pick \$vT 3 5])] - 100))\r\
    \n      :local vPer \$vToday\r\
    \n      :if (\$vMin < ((\$MQcfgHour * 60) + \$MQcfgMinute)) do={ :set vPer (\$vToday - 1) }\r\
    \n      :if ((\$vPer > \$MQperiod) || (\$vPer < (\$MQperiod - 1))) do={\r\
    \n        :set MQuse [:toarray \"\"]\r\
    \n        :set MQperiod \$vPer\r\
    \n        :set vSave true\r\
    \n        :log info \"MQ: daily quota reset\"\r\
    \n      }\r\
    \n    }\r\
    \n    # requests from the management page (dynamic address-list entries, RAM only)\r\
    \n    :foreach vR in=[/ip firewall address-list find where list=\"mq-req\"] do={\r\
    \n      :do {\r\
    \n        :local vC [:tostr [/ip firewall address-list get \$vR comment]]\r\
    \n        :if ([:pick \$vC 0 6] = \"reset:\") do={\r\
    \n          :set (\$MQuse->(\"u\" . [:pick \$vC 6 [:len \$vC]])) 0\r\
    \n        }\r\
    \n        :set vSave true\r\
    \n        /ip firewall address-list remove \$vR\r\
    \n      } on-error={}\r\
    \n    }\r\
    \n    # add what every connected session used since the previous run\r\
    \n    :local vNew [:toarray \"\"]\r\
    \n    :local vSlow \",\"\r\
    \n    :foreach vA in=[/ip hotspot active find] do={\r\
    \n      :do {\r\
    \n        :local vUser [:tostr [/ip hotspot active get \$vA user]]\r\
    \n        :local vIp [:tostr [/ip hotspot active get \$vA address]]\r\
    \n        :local vMac [:tostr [/ip hotspot active get \$vA mac-address]]\r\
    \n        :local vNow ([/ip hotspot active get \$vA bytes-in] + [/ip hotspot active get \$vA bytes-out])\r\
    \n        :local vSess (\"s\" . \$vUser . \"-\" . \$vMac . \"-\" . \$vIp)\r\
    \n        :local vOld (\$MQlast->\$vSess)\r\
    \n        :set (\$vNew->\$vSess) \$vNow\r\
    \n        :local vAdd \$vNow\r\
    \n        :if ([:typeof \$vOld] = \"num\") do={\r\
    \n          :if (\$vNow >= \$vOld) do={ :set vAdd (\$vNow - \$vOld) }\r\
    \n        }\r\
    \n        :if (\$vBaseline) do={ :set vAdd 0 }\r\
    \n        :local vIds [/ip hotspot user find where name=\$vUser]\r\
    \n        :if ([:len \$vIds] > 0) do={\r\
    \n          :local vQ [:tonum [\$fTag [/ip hotspot user get [:pick \$vIds 0] comment] \"quota\"]]\r\
    \n          :if ([:typeof \$vQ] = \"num\") do={\r\
    \n            :if (\$vQ > 0) do={\r\
    \n              :local vKey (\"u\" . \$vUser)\r\
    \n              :local vUsed (\$MQuse->\$vKey)\r\
    \n              :if ([:typeof \$vUsed] != \"num\") do={ :set vUsed 0 }\r\
    \n              :local vSum (\$vUsed + \$vAdd)\r\
    \n              :set (\$MQuse->\$vKey) \$vSum\r\
    \n              :if (\$vSum >= (\$vQ * 1048576)) do={\r\
    \n                :set vSlow (\$vSlow . \$vIp . \",\")\r\
    \n                :if (\$vUsed < (\$vQ * 1048576)) do={\r\
    \n                  :set vSave true\r\
    \n                  :log info (\"MQ: quota finished, slow speed for \" . \$vUser)\r\
    \n                }\r\
    \n              }\r\
    \n            }\r\
    \n          }\r\
    \n        }\r\
    \n      } on-error={}\r\
    \n    }\r\
    \n    :set MQlast \$vNew\r\
    \n    # sync the slow list with who is over quota right now\r\
    \n    :foreach vL in=[/ip firewall address-list find where list=\"mq-slow\"] do={\r\
    \n      :do {\r\
    \n        :local vAddr [:tostr [/ip firewall address-list get \$vL address]]\r\
    \n        :if ([:typeof [:find \$vSlow (\",\" . \$vAddr . \",\")]] != \"num\") do={\r\
    \n          /ip firewall address-list remove \$vL\r\
    \n        }\r\
    \n      } on-error={}\r\
    \n    }\r\
    \n    :foreach vIp in=[:toarray \$vSlow] do={\r\
    \n      :if ([:len \$vIp] > 0) do={\r\
    \n        :if ([:len [/ip firewall address-list find where list=\"mq-slow\" and address=\$vIp]] = 0) do={\r\
    \n          :do { /ip firewall address-list add list=\"mq-slow\" address=\$vIp timeout=1d } on-error={}\r\
    \n        }\r\
    \n      }\r\
    \n    }\r\
    \n    # every 10 minutes: stop expired subscriptions and save usage\r\
    \n    :set MQcount (\$MQcount + 1)\r\
    \n    :if (\$MQcount >= 20) do={\r\
    \n      :set MQcount 0\r\
    \n      :set vSave true\r\
    \n    }\r\
    \n    :if ((\$vToday > 0) && (\$vFirst || (\$MQcount = 0))) do={\r\
    \n      :foreach vU in=[/ip hotspot user find where disabled=no and comment~\"exp=2\"] do={\r\
    \n        :do {\r\
    \n          :local vExp [\$fDay [\$fTag [/ip hotspot user get \$vU comment] \"exp\"]]\r\
    \n          :if ((\$vExp > 0) && (\$vToday > \$vExp)) do={\r\
    \n            :local vNm [:tostr [/ip hotspot user get \$vU name]]\r\
    \n            /ip hotspot user set \$vU disabled=yes\r\
    \n            /ip hotspot active remove [find where user=\$vNm]\r\
    \n            :log info (\"MQ: subscription expired: \" . \$vNm)\r\
    \n          }\r\
    \n        } on-error={}\r\
    \n      }\r\
    \n    }\r\
    \n    :if (\$vSave) do={\r\
    \n      :local vOut (\$MQperiod . \" =period;\")\r\
    \n      :foreach vK,vV in=\$MQuse do={\r\
    \n        :if (\$vV > 0) do={ :set vOut (\$vOut . \$vV . \" \" . [:pick \$vK 1 [:len \$vK]] . \";\") }\r\
    \n      }\r\
    \n      :if (\$vOut != [/system script get [find name=\"mq-state\"] source]) do={\r\
    \n        /system script set [find name=\"mq-state\"] source=\$vOut\r\
    \n      }\r\
    \n    }\r\
    \n  } on-error={ :log error \"MQ: mq-tick failed, run mq-check\" }\r\
    \n  :set MQlock 0\r\
    \n}"
/system script add name="mq-check" policy=read,write,policy,test source="# mq-check: open New Terminal and run:  /system script run mq-check\r\
    \n:put (\"RouterOS:        \" . [/system resource get version])\r\
    \n:put (\"Clock:           \" . [/system clock get date] . \" \" . [/system clock get time])\r\
    \n:put (\"Scheduler runs:  \" . [/system scheduler get [find name=\"mq-scheduler\"] run-count])\r\
    \n:put (\"Users w/ quota:  \" . [:len [/ip hotspot user find where comment~\"quota=[1-9]\"]])\r\
    \n:put (\"Online now:      \" . [:len [/ip hotspot active find]])\r\
    \n:put (\"Slowed now:      \" . [:len [/ip firewall address-list find where list=\"mq-slow\"]])\r\
    \n:put (\"Mangle rules:    \" . [:len [/ip firewall mangle find where comment=\"mq-slow\"]] . \" (should be 2)\")\r\
    \n:put (\"Queues:          \" . [:len [/queue tree find where comment=\"mq-slow\"]] . \" (should be 2)\")\r\
    \n:put (\"Active fasttrack:\" . [:len [/ip firewall filter find where action=fasttrack-connection and disabled=no and dynamic=no]] . \" (should be 0)\")\r\
    \n:put (\"Saved usage:     \" . [/system script get [find name=\"mq-state\"] source])"

:put "4/6 slow speed rules"
/queue type add name="mq-slow-up" kind=pcq pcq-rate=$slowSpeed pcq-classifier=src-address
/queue type add name="mq-slow-down" kind=pcq pcq-rate=$slowSpeed pcq-classifier=dst-address
/ip firewall mangle add chain=forward src-address-list="mq-slow" action=mark-packet new-packet-mark="mq-slow-up" passthrough=no comment="mq-slow"
/ip firewall mangle add chain=forward dst-address-list="mq-slow" action=mark-packet new-packet-mark="mq-slow-down" passthrough=no comment="mq-slow"
/queue tree add name="mq-slow-up" parent=global packet-mark="mq-slow-up" queue="mq-slow-up" comment="mq-slow"
/queue tree add name="mq-slow-down" parent=global packet-mark="mq-slow-down" queue="mq-slow-down" comment="mq-slow"
# FastTrack traffic skips queues and is not counted, so it must be off
:foreach ft in=[/ip firewall filter find where action=fasttrack-connection and disabled=no and dynamic=no] do={
  :do {
    /ip firewall filter set $ft disabled=yes
    :put "   a FastTrack rule was disabled (required for quotas and speeds)"
  } on-error={}
}

:put "5/6 old limits"
:if ($convertOldLimits = "yes") do={
  :foreach hu in=[/ip hotspot user find] do={
    :do {
      :local oldLimit [/ip hotspot user get $hu limit-bytes-total]
      :if ([:typeof $oldLimit] = "num") do={
        :if ($oldLimit > 0) do={
          :local oldComment [:tostr [/ip hotspot user get $hu comment]]
          :if ([:typeof [:find $oldComment "MQ|"]] != "num") do={
            :local quotaMb ($oldLimit / 1048576)
            :if ($quotaMb < 1) do={ :set quotaMb 1 }
            :if ([:len $oldComment] > 0) do={ :set oldComment ($oldComment . " ") }
            /ip hotspot user set $hu limit-bytes-total=0 comment=($oldComment . "MQ|quota=" . $quotaMb . "|")
            :put ("   " . [/ip hotspot user get $hu name] . " -> " . $quotaMb . " MB daily")
          }
        }
      }
    } on-error={}
  }
}

:put "6/6 scheduler"
/system scheduler add name="mq-scheduler" start-time=startup interval=30s policy=read,write,policy,test on-event="/system script run mq-tick"
:put "DONE. Wait one minute then run:  /system script run mq-check"
