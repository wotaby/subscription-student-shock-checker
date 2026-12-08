#!/usr/bin/env python3
"""BL-051 verify_mvp.py — runs app.js core logic under node + static checks. Exit 0 = all pass."""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0


def check(name, cond, info=""):
    global passed, failed
    if cond:
        passed += 1
        print("PASS", name)
    else:
        failed += 1
        print("FAIL", name, info)


def node(expr):
    js = "const C=require(%s);console.log(JSON.stringify(%s));" % (json.dumps(os.path.join(ROOT, "app.js")), expr)
    r = subprocess.run(["node", "-e", js], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        raise RuntimeError(r.stderr)
    return json.loads(r.stdout)


def calc(items, customs=None, uni=False):
    return node("C.calc(%s)" % json.dumps({"items": items, "customs": customs or [], "hasUniLicense": uni}))


def it(id, route="monthly", usage="often", override="", selected=True, **kw):
    d = {"id": id, "selected": selected, "route": route, "usage": usage, "override": override}
    d.update(kw)
    return d


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


# T01 典型的な卒業予定大学生
r = calc([it("prime", "student"), it("spotify", "student"), it("youtube", "student")])
check("T01 current monthly 1660", r["curMonthly"] == 1660 and r["curAnnual"] == 19920, r)
check("T01 post monthly 2960 / annual 35520", r["postMonthly"] == 2960 and r["postAnnual"] == 35520, r)
check("T01 shock +15600", r["shock"] == 15600, r)
check("T01 shock alert", any(a["id"] == "shock" for a in r["alerts"]))

# T02 iOS App Store
r = calc([it("youtube", "ios")])
check("T02 ios saving 4800", r["savings"]["ios"] == 4800, r)
check("T02 total saving with annual 7360", r["savings"]["total"] == 7360, r)
check("T02 ios alert", any(a["id"] == "ios" for a in r["alerts"]))

# T03 Adobe 早期解約料
r = calc([it("adobe", "student", adobeElapsed=9, adobeYear2=True)])
check("T03 adobe fee 6270", r["adobeFee"] == 6270, r)
check("T03 adobe alert", any(a["id"] == "adobe" and "6,270" in a["text"] for a in r["alerts"]), r["alerts"])
r0 = calc([it("adobe", "student", adobeElapsed=12, adobeYear2=True)])
check("T03b elapsed 12 => fee 0", r0["adobeFee"] == 0, r0)

# T04 生成AI重複＋幽霊
r = calc([it("chatgpt", "monthly", "none"), it("claude", "monthly", "some")])
r2 = calc([it("chatgpt", "monthly", "none"), it("claude", "monthly", "none")])
check("T04 ghost savings 74400", r2["savings"]["ghost"] == 74400 and r2["savings"]["total"] == 74400, r2)
check("T04 overlap alert", any(a["id"] == "overlap" for a in r2["alerts"]))
check("T04b single AI no overlap", not any(a["id"] == "overlap" for a in calc([it("chatgpt")])["alerts"]))
check("T04c uni license + ms365 overlap", any(a["id"] == "overlap" for a in calc([it("ms365")], uni=True)["alerts"]))

# T05 手入力上書き
r = calc([it("spotify", "student", override="990")])
check("T05 override monthly 990 / annual 11880", r["curMonthly"] == 990 and r["curAnnual"] == 11880, r)
r = calc([it("prime", "monthly")], customs=[{"selected": True, "name": "X", "price": "990", "post": "", "usage": "often"}])
check("T05b custom slot sums", r["curAnnual"] == (600 + 990) * 12, r)

# T06 ゼロ件
r = calc([it("prime", selected=False)])
check("T06 zero selection => zeros, no NaN", r["curAnnual"] == 0 and r["shock"] == 0 and "NaN" not in json.dumps(r), r)
r = calc([])
check("T06b empty list ok", r["savings"]["total"] == 0, r)

# edge cases
r = calc([it("youtube", "monthly")])
check("E01 monthly->annual saving 2560", r["savings"]["annual"] == 2560, r)
r = calc([it("apple", "monthly")])
check("E02 apple annual saving 2360", r["savings"]["annual"] == 2360, r)
r = calc([it("ms365", "monthly")])
check("E03 ms365 annual saving 4260", r["savings"]["annual"] == 4260, r)
r = calc([it("prime", "monthly")])
check("E04 prime annual saving 1300", r["savings"]["annual"] == 1300, r)
r = calc([it("prime", "student", override="abc")])
check("E05 garbage override ignored", r["curMonthly"] == 300, r)
r = calc([it("prime", "annual")])
check("E06 no shock for non-student route", r["shock"] == 0, r)
cl = node("C.checklist(%s)" % json.dumps(calc([it("youtube", "ios", "none")])))
check("E07 checklist mentions 188 + disclaimer", "188" in cl and "参考目安" in cl, cl)
check("E08 ghost counted once (no double count with ios)", calc([it("youtube", "ios", "none")])["savings"]["total"] == 20160)

# static checks
html, js, css = read("index.html"), read("app.js"), read("style.css")
check("S01 key", "bl051_subscription_shock_v1" in js)
check("S02 badge text in html+js", "参考目安（2026年12月時点）" in html and "参考目安（2026年12月時点）" in js)
check("S03 no external scripts/CDN", not re.search(r"(src|href)=[\"']https?://", html) and "http" not in css)
check("S04 hotline 188 + disclaimer", "188" in html and "免責事項" in html)
check("S05 viewport", 'name="viewport"' in html)
check("S06 no ASP/affiliate links", not re.search(r"a8\.net|amazon\.co|henachokoo|afb|moshimo", html + js, re.I))
check("S07 3 custom slots", js.count("カスタム'") >= 1 and "i < 3" in js)

print("\n%d passed, %d failed" % (passed, failed))
sys.exit(0 if failed == 0 else 1)
