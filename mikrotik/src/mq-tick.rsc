# mq-tick: runs every 30 seconds from the scheduler "mq-scheduler"
:global MQcfgHour
:global MQcfgMinute
:global MQuse
:global MQlast
:global MQperiod
:global MQcount
:global MQlock
:local vRun true
:if ([:typeof $MQlock] = "num") do={
  :if ($MQlock > 0) do={
    :set MQlock ($MQlock - 1)
    :set vRun false
  }
}
:if ($vRun) do={
  :set MQlock 6
  :do {
    /system script run mq-config
    :local fTag do={
      :local vS [:tostr $1]
      :local vKey ("|" . $2 . "=")
      :local vP [:find $vS $vKey]
      :if ([:typeof $vP] != "num") do={ :return "" }
      :local vB ($vP + [:len $vKey])
      :local vE [:find $vS "|" ($vB - 1)]
      :if ([:typeof $vE] != "num") do={ :set vE [:len $vS] }
      :return [:pick $vS $vB $vE]
    }
    # day number from "2027-01-31" (v7) or "jan/31/2027" (v6), 0 when unreadable
    :local fDay do={
      :local vD [:tostr $1]
      :local vY 0
      :local vM 0
      :local vN 0
      :if ([:pick $vD 4 5] = "-") do={
        :set vY [:tonum [:pick $vD 0 4]]
        :set vM ([:tonum ("1" . [:pick $vD 5 7])] - 100)
        :set vN ([:tonum ("1" . [:pick $vD 8 10])] - 100)
      } else={
        :if ([:pick $vD 3 4] != "/") do={ :return 0 }
        :set vY [:tonum [:pick $vD 7 11]]
        :set vM (([:find "janfebmaraprmayjunjulaugsepoctnovdec" [:pick $vD 0 3]] / 3) + 1)
        :set vN ([:tonum ("1" . [:pick $vD 4 6])] - 100)
      }
      :if ($vY < 2025) do={ :return 0 }
      :if ($vM < 3) do={
        :set vY ($vY - 1)
        :set vM ($vM + 12)
      }
      :return ((365 * $vY) + ($vY / 4) - ($vY / 100) + ($vY / 400) + (((153 * ($vM - 3)) + 2) / 5) + $vN)
    }
    :local vFirst false
    :local vSave false
    :local vBaseline false
    # after a reboot: load the saved usage
    :if ([:typeof $MQuse] != "array") do={
      :set vFirst true
      :set MQuse [:toarray ""]
      :set MQlast [:toarray ""]
      :set MQperiod 0
      :set MQcount 0
      :local vTxt [:tostr [/system script get [find name="mq-state"] source]]
      :if ([:len $vTxt] < 3) do={ :set vBaseline true }
      :local vPos 0
      :while ($vPos < [:len $vTxt]) do={
        :local vEnd [:find $vTxt ";" $vPos]
        :if ([:typeof $vEnd] != "num") do={ :set vEnd [:len $vTxt] }
        :local vItem [:pick $vTxt $vPos $vEnd]
        :local vGap [:find $vItem " "]
        :if ([:typeof $vGap] = "num") do={
          :local vNum [:tonum [:pick $vItem 0 $vGap]]
          :local vNam [:pick $vItem ($vGap + 1) [:len $vItem]]
          :if ($vNam = "=period") do={ :set MQperiod $vNum } else={ :set ($MQuse->("u" . $vNam)) $vNum }
        }
        :set vPos ($vEnd + 1)
      }
    }
    # daily reset. Catches up when the router was off at the reset time
    :local vToday [$fDay [/system clock get date]]
    :if ($vToday > 0) do={
      :local vT [:tostr [/system clock get time]]
      :local vMin ((([:tonum ("1" . [:pick $vT 0 2])] - 100) * 60) + ([:tonum ("1" . [:pick $vT 3 5])] - 100))
      :local vPer $vToday
      :if ($vMin < (($MQcfgHour * 60) + $MQcfgMinute)) do={ :set vPer ($vToday - 1) }
      :if (($vPer > $MQperiod) || ($vPer < ($MQperiod - 1))) do={
        :set MQuse [:toarray ""]
        :set MQperiod $vPer
        :set vSave true
        :log info "MQ: daily quota reset"
      }
    }
    # requests from the management page (dynamic address-list entries, RAM only)
    :foreach vR in=[/ip firewall address-list find where list="mq-req"] do={
      :do {
        :local vC [:tostr [/ip firewall address-list get $vR comment]]
        :if ([:pick $vC 0 6] = "reset:") do={
          :set ($MQuse->("u" . [:pick $vC 6 [:len $vC]])) 0
        }
        :set vSave true
        /ip firewall address-list remove $vR
      } on-error={}
    }
    # add what every connected session used since the previous run
    :local vNew [:toarray ""]
    :local vSlow ","
    :foreach vA in=[/ip hotspot active find] do={
      :do {
        :local vUser [:tostr [/ip hotspot active get $vA user]]
        :local vIp [:tostr [/ip hotspot active get $vA address]]
        :local vMac [:tostr [/ip hotspot active get $vA mac-address]]
        :local vNow ([/ip hotspot active get $vA bytes-in] + [/ip hotspot active get $vA bytes-out])
        :local vSess ("s" . $vUser . "-" . $vMac . "-" . $vIp)
        :local vOld ($MQlast->$vSess)
        :set ($vNew->$vSess) $vNow
        :local vAdd $vNow
        :if ([:typeof $vOld] = "num") do={
          :if ($vNow >= $vOld) do={ :set vAdd ($vNow - $vOld) }
        }
        :if ($vBaseline) do={ :set vAdd 0 }
        :local vIds [/ip hotspot user find where name=$vUser]
        :if ([:len $vIds] > 0) do={
          :local vQ [:tonum [$fTag [/ip hotspot user get [:pick $vIds 0] comment] "quota"]]
          :if ([:typeof $vQ] = "num") do={
            :if ($vQ > 0) do={
              :local vKey ("u" . $vUser)
              :local vUsed ($MQuse->$vKey)
              :if ([:typeof $vUsed] != "num") do={ :set vUsed 0 }
              :local vSum ($vUsed + $vAdd)
              :set ($MQuse->$vKey) $vSum
              :if ($vSum >= ($vQ * 1048576)) do={
                :set vSlow ($vSlow . $vIp . ",")
                :if ($vUsed < ($vQ * 1048576)) do={
                  :set vSave true
                  :log info ("MQ: quota finished, slow speed for " . $vUser)
                }
              }
            }
          }
        }
      } on-error={}
    }
    :set MQlast $vNew
    # sync the slow list with who is over quota right now
    :foreach vL in=[/ip firewall address-list find where list="mq-slow"] do={
      :do {
        :local vAddr [:tostr [/ip firewall address-list get $vL address]]
        :if ([:typeof [:find $vSlow ("," . $vAddr . ",")]] != "num") do={
          /ip firewall address-list remove $vL
        }
      } on-error={}
    }
    :foreach vIp in=[:toarray $vSlow] do={
      :if ([:len $vIp] > 0) do={
        :if ([:len [/ip firewall address-list find where list="mq-slow" and address=$vIp]] = 0) do={
          :do { /ip firewall address-list add list="mq-slow" address=$vIp timeout=1d } on-error={}
        }
      }
    }
    # every 10 minutes: stop expired subscriptions and save usage
    :set MQcount ($MQcount + 1)
    :if ($MQcount >= 20) do={
      :set MQcount 0
      :set vSave true
    }
    :if (($vToday > 0) && ($vFirst || ($MQcount = 0))) do={
      :foreach vU in=[/ip hotspot user find where disabled=no and comment~"exp=2"] do={
        :do {
          :local vExp [$fDay [$fTag [/ip hotspot user get $vU comment] "exp"]]
          :if (($vExp > 0) && ($vToday > $vExp)) do={
            :local vNm [:tostr [/ip hotspot user get $vU name]]
            /ip hotspot user set $vU disabled=yes
            /ip hotspot active remove [find where user=$vNm]
            :log info ("MQ: subscription expired: " . $vNm)
          }
        } on-error={}
      }
    }
    :if ($vSave) do={
      :local vOut ($MQperiod . " =period;")
      :foreach vK,vV in=$MQuse do={
        :if ($vV > 0) do={ :set vOut ($vOut . $vV . " " . [:pick $vK 1 [:len $vK]] . ";") }
      }
      :if ($vOut != [/system script get [find name="mq-state"] source]) do={
        /system script set [find name="mq-state"] source=$vOut
      }
    }
  } on-error={ :log error "MQ: mq-tick failed, run mq-check" }
  :set MQlock 0
}
