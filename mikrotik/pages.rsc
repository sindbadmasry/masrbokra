# تركيب صفحات تسجيل الدخول في فولدر الهوت سبوت الحالي
# تنبيه: يستبدل login.html و status.html و logout.html و alogin.html
:local base "https://raw.githubusercontent.com/sindbadmasry/masrbokra/claude/elegant-ritchie-7ia85x/mikrotik/hotspot/"
:local dirs ""
:foreach hs in=[/ip hotspot find] do={
  :do {
    :local pr [/ip hotspot get $hs profile]
    :local dir [:tostr [/ip hotspot profile get [find where name=$pr] html-directory]]
    :if ([:typeof [:find $dirs ("," . $dir . ",")]] != "num") do={
      :set dirs ($dirs . "," . $dir . ",")
      :put ("Hotspot folder: " . $dir)
      :if ([:len [/file find where name=($dir . "/mq-config.js")]] = 0) do={
        /tool fetch url=($base . "mq-config.js") dst-path=($dir . "/mq-config.js")
      }
      :foreach f in={"mq.css";"mq.js";"alogin.html";"logout.html";"status.html";"login.html"} do={
        /tool fetch url=($base . $f) dst-path=($dir . "/" . $f)
      }
      :put "   pages installed"
    }
  } on-error={ :put "   FAILED: check that the router has internet, then run again" }
}
:if ([:len $dirs] = 0) do={ :put "No hotspot server found. Run /ip hotspot setup first" }
