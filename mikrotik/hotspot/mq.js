(function () {
  function el(id) { return document.getElementById(id); }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  var router = document.body.getAttribute("data-identity") || "";
  var name = MQ.name || (/^mikrotik$/i.test(router) ? "" : router) || "شبكة الإنترنت";
  if (el("net")) el("net").textContent = name;
  document.title = name;

  if (MQ.phone && el("help")) {
    el("help").hidden = false;
    el("tel").textContent = MQ.phone;
    el("tel").href = "tel:" + MQ.phone;
  }

  // العد التنازلي لميعاد تجديد الرصيد
  if (el("left")) {
    var h = MQ.resetHour, h12 = h % 12 || 12;
    el("at").textContent = h12 + ":" + two(MQ.resetMinute) + (h < 12 ? " صباحاً" : " مساءً");
    if (el("slow")) el("slow").textContent = MQ.slowSpeed;
    var tick = function () {
      var now = new Date(), t = new Date(now);
      t.setHours(h, MQ.resetMinute, 0, 0);
      if (t <= now) t.setDate(t.getDate() + 1);
      var s = Math.floor((t - now) / 1000);
      el("left").textContent = two(Math.floor(s / 3600)) + ":" + two(Math.floor(s / 60) % 60) + ":" + two(s % 60);
      el("bar").style.width = (100 - s / 864) + "%";
    };
    tick();
    setInterval(tick, 1000);
  }

  // ترجمة رسائل الراوتر
  var err = el("err");
  if (err) {
    var m = err.textContent, map = [
      [/invalid (username|password)|wrong|password/i, "اسم المستخدم أو كلمة المرور غير صحيحة"],
      [/disabled|expired/i, "الاشتراك متوقف أو منتهي. تواصل معنا للتجديد"],
      [/no more sessions|already|session limit/i, "الحساب مفتوح على جهاز آخر. سجّل الخروج منه أولاً"],
      [/uptime limit|traffic limit|transfer limit/i, "انتهى الرصيد المتاح لهذا الحساب"],
      [/radius|not responding|internal|config|shutting/i, "الخدمة غير متاحة الآن. حاول بعد قليل"]
    ];
    for (var i = 0; i < map.length; i++) if (map[i][0].test(m)) { err.textContent = map[i][1]; break; }
  }

  var eye = el("eye");
  if (eye) eye.onclick = function () {
    var p = document.login.password, show = p.type === "password";
    p.type = show ? "text" : "password";
    eye.textContent = show ? "إخفاء" : "إظهار";
  };
})();
