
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
