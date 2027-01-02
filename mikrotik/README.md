# ميكروتيك: رصيد يومي للهوت سبوت وإدارة الاشتراكات

- رصيد كل مشترك يتجدد يومياً الساعة 10 مساءً (قابلة للتعديل). لو الراوتر كان مطفياً وقتها، يتجدد أول ما يشتغل.
- لو الرصيد خلص قبل الميعاد، السرعة تنزل إلى 128k رفع و128k تحميل لكل جهاز بدون فصل، وترجع وحدها عند التجديد.
- الاشتراك المنتهي يتوقف تلقائياً.

للهوت سبوت فقط (ليس PPPoE)، RouterOS 6.43 أو أحدث. **لم يُجرَّب بعد على راوتر حقيقي**، فابدأ بنسخة احتياطية وجرّب على حساب واحد.

## التركيب من الموبايل

افتح تطبيق MikroTik أو WebFig ثم **Terminal**، والصق الأوامر واحداً واحداً.

**1) نسخة احتياطية**
```
/system backup save name=before-mq
```

**2) سكريبت الرصيد**
```
/tool fetch url="https://raw.githubusercontent.com/sindbadmasry/masrbokra/claude/elegant-ritchie-7ia85x/mikrotik/install.rsc" dst-path=mq-install.rsc
```
```
/import mq-install.rsc
```

**3) فحص بعد دقيقة**
```
/system script run mq-check
```
لازم `Scheduler runs` يزيد، و`Mangle rules` و`Queues` = 2، و`Active fasttrack` = 0، والساعة مضبوطة.

**4) صفحات الدخول** (تستبدل login وstatus وlogout وalogin. لو عندك صفحات معدلة نزّلها من Files أولاً)
```
/tool fetch url="https://raw.githubusercontent.com/sindbadmasry/masrbokra/claude/elegant-ritchie-7ia85x/mikrotik/pages.rsc" dst-path=mq-pages.rsc
```
```
/import mq-pages.rsc
```
اسم الشبكة في الصفحة هو اسم الراوتر: `/system identity set name="اسم الشبكة"`. رقم الدعم من ملف `mq-config.js` داخل فولدر الهوت سبوت.

### ما الذي يغيره install.rsc؟
- أي مستخدم عليه **Limit Bytes Total** يتحول إلى رصيد يومي بنفس القيمة، لأن الليميت الأصلي يفصل العميل بدلاً من تبطيئه.
- يوقف قاعدة **FastTrack**، لأن ترافيكها لا يُحسب ولا تُطبق عليه السرعات. هذا يزيد الحمل على المعالج.
- يضبط المنطقة الزمنية على القاهرة ويفعّل NTP.

### تغيير الميعاد
مثال للعاشرة صباحاً (وعدّل `resetHour` في `mq-config.js` أيضاً):
```
/system script set mq-config source=":global MQcfgHour 10; :global MQcfgMinute 0"
```

### تجربة سريعة
حط رصيد 20 ميجا لحساب تجريبي، ادخل به وحمّل أكثر من 20 ميجا. خلال 30 ثانية السرعة تنزل:
```
/ip hotspot user set [find name=test] comment="MQ|quota=20|"
```

## صفحة الإدارة

برنامج بايثون صغير بدون مكتبات يعمل على موبايل أندرويد أو كمبيوتر. السكريبت على الراوتر يعمل وحده حتى والبرنامج مقفول.

على أندرويد ثبّت **Termux** ثم:
```
pkg install -y python curl
mkdir -p mq && cd mq
curl -O "https://raw.githubusercontent.com/sindbadmasry/masrbokra/claude/elegant-ritchie-7ia85x/mikrotik/admin/{admin.py,index.html}"
python admin.py
```
افتح <http://127.0.0.1:8088> وادخل بعنوان الراوتر وحساب الأدمن. في المرات التالية: `cd mq && python admin.py`.

لازم خدمة **api** تكون شغالة من IP > Services. الاتصال بها غير مشفر، فاستخدمها من شبكتك فقط ولا تفتح المنفذ 8728 على الإنترنت.

## حدود معروفة
- انقطاع الكهرباء قد يضيّع حتى 10 دقائق من حساب الاستهلاك، وخروج العميل قد يضيّع حتى 30 ثانية.
- قواعد Mangle سابقة فيها `passthrough=no` في forward قد تمنع التبطيء. انقل قاعدتي `mq-slow` فوقها.

## الإزالة
```
/tool fetch url="https://raw.githubusercontent.com/sindbadmasry/masrbokra/claude/elegant-ritchie-7ia85x/mikrotik/uninstall.rsc" dst-path=mq-uninstall.rsc
```
```
/import mq-uninstall.rsc
```
ولإرجاع صفحات الدخول الأصلية: IP > Hotspot > Server Profiles > Reset HTML.

## للتطوير
عدّل في `src/` ثم `python3 build.py`. الاختبارات: `python3 tests/test_mikrotik.py`. عند الدمج في main عدّل مسار الفرع هنا وفي `pages.rsc`.
