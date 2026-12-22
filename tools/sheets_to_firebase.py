#!/usr/bin/env python3
"""
تحويل ملف Google Sheets القديم (مُنزَّل بصيغة xlsx) إلى ملف استيراد للتطبيق.

الاستخدام:
    python3 tools/sheets_to_firebase.py masrdb.xlsx masrbokra-import.json

الناتج يُستورد من التطبيق: الإدارة ← النسخ الاحتياطي ← استرجاع نسخة.
التطبيق عند الاستيراد ينشئ حسابات المستخدمين الناقصة بكلمات مرور جديدة،
ويربط كل سجل حضور وأداء وإجازة بحساب صاحبه.

المعرّفات ثابتة (مشتقة من الملف) فإعادة الاستيراد لا تكرر البيانات.
يحتاج: pip install openpyxl
"""
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, date

import openpyxl

AR_DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
DEDUCTIBLE = {'اعتيادي', 'عارضة'}


def sheet_rows(wb, name, width):
    if name not in wb.sheetnames:
        return [], []
    rows = [tuple(r) + (None,) * width for r in wb[name].iter_rows(values_only=True)]
    rows = [r[:width] for r in rows if any(c not in (None, '') for c in r)]
    return (rows[0], rows[1:]) if rows else ([], [])


def text(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def iso_date(v):
    if isinstance(v, (datetime, date)):
        return v.strftime('%Y-%m-%d')
    s = text(v).translate(AR_DIGITS)
    m = re.match(r'(\d{4})[-/](\d{1,2})[-/](\d{1,2})', s)
    if m:
        return f'{m[1]}-{int(m[2]):02d}-{int(m[3]):02d}'
    m = re.match(r'(\d{1,2})[-/](\d{1,2})[-/](\d{4})', s)
    if m:
        return f'{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}'
    return ''


def iso_timestamp(v):
    """'4:13:36 م 2026/03/01' أو ISO → نص ISO (للترتيب فقط)"""
    if isinstance(v, datetime):
        return v.strftime('%Y-%m-%dT%H:%M:%S+02:00')
    s = text(v).translate(AR_DIGITS)
    if re.match(r'\d{4}-\d{2}-\d{2}T', s):
        return s
    m = re.match(r'(\d{1,2}):(\d{2}):(\d{2})\s*([صم])\s*(\d{4})/(\d{1,2})/(\d{1,2})', s)
    if m:
        h = int(m[1]) % 12 + (12 if m[4] == 'م' else 0)
        return f'{m[5]}-{int(m[6]):02d}-{int(m[7]):02d}T{h:02d}:{m[2]}:{m[3]}+02:00'
    return ''


def parse_ids(cell, default_year):
    """أكواد الطلاب من خلية الحضور. Google Sheets حوّل بعض الخلايا مثل '15 . 6' إلى تاريخ."""
    fixed = None
    if isinstance(cell, datetime):
        parts = [cell.day, cell.month] + ([cell.year % 100] if cell.year != default_year else [])
        fixed = cell.strftime('%Y-%m-%d')
        raw = [str(p) for p in parts]
    elif isinstance(cell, (int, float)):
        raw = [text(cell)]
    else:
        raw = re.findall(r'\d+', text(cell).translate(AR_DIGITS))
    out = []
    for r in raw:
        r = str(int(r))
        if r != '0' and r not in out:
            out.append(r)
    return out, fixed


def split_keywords(s, known):
    """تقسيم نص الأنشطة. بعض الأنشطة نفسها فيها فواصل، لذلك نطابق أولاً مع قائمة الأنشطة المعروفة."""
    s = text(s)
    items = []
    known = sorted({k for k in known if k}, key=len, reverse=True)
    while s:
        s = s.lstrip('،, ').strip()
        if not s:
            break
        hit = next((k for k in known if s.startswith(k) and (len(s) == len(k) or s[len(k):].lstrip().startswith(('،', ',')))), None)
        if not hit:
            m = re.search(r'(?<! )[،,]\s', s)
            hit = s[:m.start()] if m else s
        items.append(hit.strip())
        s = s[len(hit):]
    return [i for i in items if i]


def convert(path, current_year=None):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    report = {'warnings': []}
    warn = report['warnings'].append

    # ---------- المستخدمون ----------
    _, urows = sheet_rows(wb, 'Users', 6)
    users = []
    for r in urows:
        username = text(r[0]).lower()
        if not username:
            continue
        users.append({
            'username': username, 'name': text(r[2]) or username,
            'role': 'Admin' if text(r[3]).lower() == 'admin' else 'Teacher',
            'sheetBalance': float(r[4]) if isinstance(r[4], (int, float)) else None,
            'photo': text(r[5]),
        })
    by_key = {}
    for u in users:
        by_key[u['username']] = u
        by_key[u['name']] = u

    def who(v):
        v = text(v)
        return by_key.get(v) or by_key.get(v.lower())

    # ---------- الإجازات ----------
    _, lrows = sheet_rows(wb, 'LeaveRequests', 6)
    leaves = []
    for r in lrows:
        if not text(r[1]):
            continue
        u = who(r[1])
        if not u:
            warn(f'إجازة لاسم غير موجود في المستخدمين: {text(r[1])}')
        status = text(r[4]) or 'Pending'
        if status not in ('Pending', 'Approved', 'Rejected'):
            warn(f'حالة إجازة غير معروفة "{status}" ({text(r[0])}) — حُفظت كما هي')
        rid = text(r[0]) or f'row-{len(leaves) + 2}'
        leaves.append({
            '_id': 'legacy-' + re.sub(r'[^A-Za-z0-9_-]', '_', rid),
            'teacher': u['name'] if u else text(r[1]), 'teacherUsername': u['username'] if u else '',
            'date': iso_date(r[2]), 'type': text(r[3]) or 'اعتيادي', 'status': status,
            'manual': rid.startswith('MAN-'), 'legacyId': rid,
            'createdAt': iso_date(r[5]) + 'T00:00:00+02:00' if iso_date(r[5]) else '',
            'importedFrom': 'google-sheets',
        })
    years = Counter(l['date'][:4] for l in leaves if l['date'])
    year = str(current_year or (max(years) if years else datetime.now().year))

    # الرصيد في الشيت هو "المتبقي". في التطبيق الجديد: المتبقي = الرصيد السنوي − الإجازات المخصومة هذا العام
    used = Counter(l['teacherUsername'] for l in leaves if l['status'] == 'Approved' and l['type'] in DEDUCTIBLE and l['date'].startswith(year))
    for u in users:
        if u['sheetBalance'] is None:
            u['annualBalance'] = 21
        else:
            u['annualBalance'] = int(u['sheetBalance'] + used[u['username']])
        u['remainingBalance'] = u['annualBalance'] - used[u['username']]

    # ---------- الطلاب ----------
    _, srows = sheet_rows(wb, 'Students', 5)
    students, seen = [], {}
    for r in srows:
        sid = text(r[0]).translate(AR_DIGITS)
        name = text(r[1])
        if not sid or not name:
            continue
        sid = str(int(sid)) if sid.isdigit() else sid
        shift = text(r[2])
        s = {
            '_id': sid, 'id': sid, 'name': name, 'shift': shift,
            'type': 'كادر' if 'كادر' in shift or 'كادر' in name else 'طالب',
            'currentLevel': text(r[3]), 'newLevel': text(r[4]), 'active': True,
            'importedFrom': 'google-sheets',
        }
        if sid in seen:
            s['duplicateOf'] = sid
        seen.setdefault(sid, []).append(s)
        students.append(s)

    # ---------- الحضور ----------
    _, arows = sheet_rows(wb, 'Attendance', 7)
    attendance, recovered, dropped = [], [], []
    for i, r in enumerate(arows, start=2):
        d = iso_date(r[2])
        ids, fixed = parse_ids(r[1], int(year))
        if fixed:
            recovered.append({'row': i, 'cell': fixed, 'ids': ids})
        if not d or not ids:
            dropped.append({'row': i, 'value': text(r[1]), 'date': d})
            continue
        teachers = [t.strip() for t in text(r[4]).split(' - ') if t.strip()]
        names = []
        for t in teachers:
            u = who(t)
            names.append(u['name'] if u else t)
            if not u:
                warn(f'سطر حضور {i}: مدرس غير موجود في المستخدمين "{t}"')
        notes = ' — '.join(x for x in (text(r[5]), text(r[6])) if x)
        attendance.append({
            '_id': f'legacy-att-{i}', 'date': d, 'studentIds': ids,
            'programs': [p.strip() for p in text(r[3]).split(' - ') if p.strip()],
            'teacherNames': names, 'notes': notes,
            'createdAt': iso_timestamp(r[0]), 'importedFrom': 'google-sheets',
        })

    # الكود المكرر: نرجّح صاحب الكود بفترة الحضور (صباحي/مسائي) في السجلات التي ورد فيها
    for sid, lst in seen.items():
        if len(lst) < 2:
            continue
        hours = [int(a['createdAt'][11:13]) for a in attendance if sid in a['studentIds'] and len(a['createdAt']) > 13]
        pm = sum(1 for h in hours if h >= 13)
        am = len(hours) - pm
        likely = 'مسائي' if pm >= am else 'صباحي'
        keeper = next((s for s in lst if s['shift'] == likely), lst[0])
        used_ids = {s['id'] for s in students}
        next_id = max(int(s['id']) for s in students if s['id'].isdigit()) + 1
        for s in lst:
            if s is keeper:
                s.pop('duplicateOf', None)
                continue
            while str(next_id) in used_ids:
                next_id += 1
            s['legacyId'] = sid
            s['id'] = s['_id'] = str(next_id)
            s['notes'] = f'كان مسجلاً بالكود {sid} مكرراً مع طالب آخر'
            s.pop('duplicateOf', None)
            used_ids.add(str(next_id))
            warn(f'الكود {sid} مكرر: بقي "{keeper["name"]}" ({keeper["shift"]}) على {sid} لأن سجلات الحضور به '
                 f'{"مسائية" if likely == "مسائي" else "صباحية"} في الغالب ({pm} مساءً / {am} صباحاً)، '
                 f'ونُقل "{s["name"]}" إلى الكود {s["id"]}')

    # ---------- الأنشطة (Settings) ----------
    _, trows = sheet_rows(wb, 'Settings', 4)
    activities, known = [], defaultdict(dict)
    for i, r in enumerate(trows, start=2):
        program, level, keyword = text(r[0]), text(r[1]), text(r[2])
        if not program or not keyword:
            continue
        if keyword in known[program]:
            continue
        known[program][keyword] = level
        activities.append({
            '_id': f'legacy-act-{i}', 'program': program, 'level': level, 'keyword': keyword,
            'usageCount': int(r[3]) if isinstance(r[3], (int, float)) else 0,
            'importedFrom': 'google-sheets',
        })

    # ---------- الأداء اليومي ----------
    _, prow = sheet_rows(wb, 'DailyPerformance', 5)
    performance = []
    for i, r in enumerate(prow, start=2):
        d, program = iso_date(r[1]), text(r[3])
        if not d or not program:
            continue
        u = who(r[2])
        if not u:
            warn(f'سطر أداء {i}: مدرس غير موجود "{text(r[2])}"')
        kws = split_keywords(r[4], known[program].keys())
        performance.append({
            '_id': f'legacy-perf-{i}', 'date': d, 'program': program,
            'items': [{'keyword': k, 'level': known[program].get(k, '')} for k in kws],
            'notes': '', 'teacher': u['name'] if u else text(r[2]), 'teacherUsername': u['username'] if u else '',
            'createdAt': iso_timestamp(r[0]), 'importedFrom': 'google-sheets',
        })

    # ---------- التقرير ----------
    registered = {s['id'] for s in students}
    unknown = Counter(sid for a in attendance for sid in a['studentIds'] if sid not in registered)
    report.update({
        'year': year,
        'counts': {'users': len(users), 'students': len(students), 'attendance': len(attendance),
                   'activities': len(activities), 'performance': len(performance), 'leaves': len(leaves)},
        'recoveredDateCells': recovered, 'droppedAttendanceRows': dropped,
        'unregisteredStudentIds': dict(sorted(unknown.items(), key=lambda kv: int(kv[0]) if kv[0].isdigit() else 0)),
        'balances': {u['username']: {'sheet': u['sheetBalance'], 'annual': u['annualBalance'], 'remaining': u['remainingBalance']} for u in users},
    })
    for u in users:
        for k in ('sheetBalance', 'remainingBalance'):
            u.pop(k, None)
        u['canViewReport'] = u['role'] == 'Admin'
        u['active'] = True

    return {
        'app': 'masrbokra', 'version': 1, 'source': 'google-sheets',
        'exportedAt': datetime.now().isoformat(timespec='seconds'),
        'collections': {'users': users, 'students': students, 'activities': activities,
                        'attendance': attendance, 'performance': performance, 'leaves': leaves},
        'report': report,
    }


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out = convert(sys.argv[1])
    with open(sys.argv[2], 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps(out['report'], ensure_ascii=False, indent=1))
