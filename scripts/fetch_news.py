#!/usr/bin/env python3
"""
信頼できる無料のニュースRSSを集めて、同じ出来事をまとめ、重要度を付けて
site/data/news.json に書き出すスクリプト。GitHub Actions から毎時実行される。

重要度の考え方（数字が大きいほど重要）:
  - 何社が同じ出来事を報じているか（いちばん効く）
  - 編集部が「主要」「トップ」に選んでいるか（NHK主要・Yahoo!トピックス主要・Google トップ）
  - 新しさ（時間がたつほど少しずつ下がる）
本文は転載せず、見出し・媒体名・元記事へのリンクだけを保存する。
"""
import calendar
import html
import json
import math
import os
import re
import sys
import time
import unicodedata
from datetime import datetime, timezone

import feedparser

OUT = os.environ.get("NEWS_OUT", os.path.join(os.path.dirname(__file__), "..", "site", "data", "news.json"))
UA = "Mozilla/5.0 (compatible; YujiLabNewsBot/1.0; personal reading app)"
MAX_AGE_H = 48

GN_JA = "hl=ja&gl=JP&ceid=JP:ja"
GN_EN = "hl=en-US&gl=US&ceid=US:en"

# name, url, category (None = 総合), editorial_top(編集部のトップ選定), lang
FEEDS = [
    ("NHK", "https://www3.nhk.or.jp/rss/news/cat0.xml", None, True, "ja"),
    ("NHK", "https://www3.nhk.or.jp/rss/news/cat1.xml", "society", False, "ja"),
    ("NHK", "https://www3.nhk.or.jp/rss/news/cat3.xml", "science", False, "ja"),
    ("NHK", "https://www3.nhk.or.jp/rss/news/cat4.xml", "politics", False, "ja"),
    ("NHK", "https://www3.nhk.or.jp/rss/news/cat5.xml", "economy", False, "ja"),
    ("NHK", "https://www3.nhk.or.jp/rss/news/cat6.xml", "world", False, "ja"),
    ("Yahoo!トピックス", "https://news.yahoo.co.jp/rss/topics/top-picks.xml", None, True, "ja"),
    ("Yahoo!トピックス", "https://news.yahoo.co.jp/rss/topics/domestic.xml", "~society", False, "ja"),
    ("Yahoo!トピックス", "https://news.yahoo.co.jp/rss/topics/world.xml", "world", False, "ja"),
    ("Yahoo!トピックス", "https://news.yahoo.co.jp/rss/topics/business.xml", "economy", False, "ja"),
    ("Yahoo!トピックス", "https://news.yahoo.co.jp/rss/topics/it.xml", "science", False, "ja"),
    ("Yahoo!トピックス", "https://news.yahoo.co.jp/rss/topics/science.xml", "science", False, "ja"),
    ("Google ニュース", f"https://news.google.com/rss?{GN_JA}", None, True, "ja"),
    ("Google ニュース", f"https://news.google.com/rss/headlines/section/topic/NATION?{GN_JA}", "~society", False, "ja"),
    ("Google ニュース", f"https://news.google.com/rss/headlines/section/topic/WORLD?{GN_JA}", "~world", False, "ja"),
    ("Google ニュース", f"https://news.google.com/rss/headlines/section/topic/BUSINESS?{GN_JA}", "~economy", False, "ja"),
    ("Google ニュース", f"https://news.google.com/rss/headlines/section/topic/SCIENCE?{GN_JA}", "~science", False, "ja"),
    ("Google ニュース", f"https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?{GN_JA}", "~science", False, "ja"),
    # 英語（国際ニュース）
    ("BBC", "https://feeds.bbci.co.uk/news/world/rss.xml", "english", False, "en"),
    ("BBC", "https://feeds.bbci.co.uk/news/business/rss.xml", "english", False, "en"),
    ("NPR", "https://feeds.npr.org/1004/rss.xml", "english", False, "en"),
    ("The Guardian", "https://www.theguardian.com/world/rss", "english", False, "en"),
    ("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml", "english", False, "en"),
    ("Google News", f"https://news.google.com/rss/headlines/section/topic/WORLD?{GN_EN}", "english", True, "en"),
]

CATEGORIES = [
    {"id": "top", "name": "重要"},
    {"id": "politics", "name": "政治"},
    {"id": "economy", "name": "経済"},
    {"id": "world", "name": "国際"},
    {"id": "society", "name": "社会"},
    {"id": "law", "name": "法・司法"},
    {"id": "science", "name": "科学・IT"},
    {"id": "english", "name": "World (EN)"},
]

# カテゴリ不明（総合フィード）の記事を振り分けるためのキーワード
KEYWORDS = {
    "politics": ["首相", "内閣", "国会", "衆院", "参院", "衆議院", "参議院", "自民", "立憲", "維新", "公明", "国民民主",
                 "共産", "れいわ", "参政", "選挙", "政権", "閣議", "大臣", "知事", "与党", "野党", "政府", "総裁", "党首"],
    "economy": ["株", "円安", "円高", "日銀", "金利", "経済", "GDP", "物価", "賃金", "企業", "決算", "市場", "為替",
                "インフレ", "関税", "投資", "売上", "利上げ", "利下げ", "雇用", "銀行", "証券"],
    "world": ["米国", "アメリカ", "米大統領", "トランプ", "中国", "ロシア", "ウクライナ", "韓国", "北朝鮮", "イスラエル",
              "ガザ", "イラン", "EU", "欧州", "国連", "NATO", "台湾", "インド", "英国", "フランス", "ドイツ", "首脳会談"],
    "science": ["研究", "科学", "宇宙", "AI", "人工知能", "ロケット", "JAXA", "NASA", "ノーベル", "医療", "ワクチン",
                "感染", "地震", "気象", "IT", "半導体", "スマホ", "サイバー", "ソフト", "アプリ"],
    "society": ["事件", "事故", "逮捕", "警察", "火災", "死亡", "けが", "学校", "大雪", "大雨", "台風", "避難", "被害"],
}
LAW_WORDS = ["裁判", "判決", "最高裁", "高裁", "地裁", "家裁", "司法", "起訴", "検察", "弁護士", "訴訟", "違憲", "合憲",
             "法案", "法改正", "改正法", "条例", "憲法", "刑法", "民法", "成立", "施行", "差し止め", "賠償", "控訴", "上告",
             "無罪", "有罪", "判例", "法務", "国際司法裁判所", "ICJ", "ICC", "仲裁"]
LAW_WORDS_EN = ["court", "ruling", "judge", "lawsuit", "supreme court", "verdict", "legal", "law ", "prosecut", "tribunal",
                "icj", "icc", "sanction", "treaty", "constitution"]


def norm(s):
    s = unicodedata.normalize("NFKC", s or "")
    s = html.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def strip_publisher(title, publisher):
    # Google ニュースの見出しは「見出し - 媒体名」になっている
    if publisher and title.endswith(" - " + publisher):
        return title[: -(len(publisher) + 3)].strip()
    m = re.match(r"^(.*) - ([^-]{1,40})$", title)
    if m and publisher is None:
        return m.group(1).strip()
    return title


def tokens(title, lang):
    t = norm(title).lower()
    t = re.sub(r"[【】「」『』（）()\[\]〈〉《》、。,.:;!?！？・\"'“”‘’…\-–—|/]", " ", t)
    if lang == "en":
        stop = {"the", "a", "an", "of", "to", "in", "on", "for", "and", "is", "at", "as", "with", "by", "after", "over", "from", "says"}
        return {w for w in t.split() if len(w) > 2 and w not in stop}
    t = t.replace(" ", "")
    return {t[i:i + 2] for i in range(len(t) - 1)}


def keyterms(title, lang):
    """固有名詞や数字（壱番屋・710億 など）を拾う。見出しの言い回しが違っても同じ話題をまとめるため"""
    if lang == "en":
        return {w for w in re.findall(r"[A-Z][a-z]{2,}|\d[\d,.]*", title) if w.lower() not in ("the", "this")}
    t = norm(title)
    return set(re.findall(r"[\u30A0-\u30FF]{3,}|[\u4E00-\u9FFF]{2,}|[A-Za-z]{3,}|\d+(?:\.\d+)?[億万兆]?", t))


def jaccard(a, b):
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def classify(title, lang):
    if lang == "en":
        return "english"
    best, best_n = None, 0
    for cat, words in KEYWORDS.items():
        n = sum(1 for w in words if w in title)
        if n > best_n:
            best, best_n = cat, n
    return best


# 教養ニュースとしては扱わない芸能・スポーツ（「重要」に混ざらないよう除外）
ENT_WORDS = ["M-1", "芸人", "映画", "ドラマ", "アニメ", "歌手", "アイドル", "俳優", "女優", "Netflix", "ヱヴァ", "エヴァ",
             "紅白", "大相撲", "横綱", "大関", "関脇", "野球", "サッカー", "ゴルフ", "テニス", "選手", "監督", "優勝", "移籍",
             "Jリーグ", "NBA", "MLB", "大谷", "W杯", "フィギュア", "競馬", "ラグビー", "バスケ", "引退", "結婚", "熱愛",
             "ライブ", "コンサート", "主演", "ONE PIECE", "漫画", "声優", "芸能", "タレント", "YouTuber", "SNSで話題", "ネット騒然", "の声"]
ENT_PUBS = ["日刊スポーツ", "スポニチ", "サンケイスポーツ", "サンスポ", "デイリースポーツ", "スポーツ報知", "中日スポーツ",
            "東スポ", "オリコン", "モデルプレス", "ORICON", "シネマトゥデイ", "映画.com", "Number", "Full-Count", "サッカーキング",
            "日刊スポ", "女性自身", "週刊女性", "スポーツニッポン", "ENCOUNT", "THE ANSWER"]
ENT_EN = ["premier league", "football", "nfl", "nba", "celebrity", "box office", "oscars", "grammy"]


def is_ent(title, publisher, lang):
    if lang == "en":
        low = title.lower()
        return any(w in low for w in ENT_EN)
    if any(p in (publisher or "") or p in title for p in ENT_PUBS):
        return True
    return any(w in title for w in ENT_WORDS)


def is_law(title, lang):
    if lang == "en":
        low = title.lower()
        return any(w in low for w in LAW_WORDS_EN)
    return any(w in title for w in LAW_WORDS)


def parse_related(desc):
    """Google ニュースの description には同じ話題の他社記事が並んでいるので、媒体名を拾う"""
    pubs = re.findall(r"<font[^>]*>([^<]+)</font>", desc or "")
    return [norm(p) for p in pubs if p.strip()]


def fetch(feed):
    name, url, cat, top, lang = feed
    d = feedparser.parse(url, agent=UA, request_headers={"Accept-Language": "ja,en;q=0.8"})
    items = []
    for e in d.entries[:60]:
        title = norm(e.get("title"))
        link = e.get("link")
        if not title or not link:
            continue
        publisher = name
        src = e.get("source")
        if src and src.get("title"):
            publisher = norm(src.get("title"))
        title = strip_publisher(title, publisher if publisher != name else None)
        if name == "Yahoo!トピックス":
            m = re.search(r"[（(]([^()（）]{2,20})[)）]$", title)
            if m:
                publisher, title = m.group(1), title[: m.start()].strip()
        t = None
        for key in ("published_parsed", "updated_parsed"):
            if e.get(key):
                t = int(calendar.timegm(e[key]))
                break
        related = parse_related(e.get("summary") or e.get("description")) if "news.google.com" in url else []
        items.append({
            "title": title, "url": link, "publisher": publisher, "feed": name,
            "time": t, "cat": cat, "top": top, "lang": lang, "related": related,
        })
    ok = bool(items) and not (d.get("bozo") and not d.entries)
    return items, ok, len(items)


def build(raw, now):
    # 古すぎる記事は捨てる（時刻がない記事は今とみなす）
    raw = [r for r in raw if r["time"] is None or now - r["time"] <= MAX_AGE_H * 3600]
    for r in raw:
        if r["time"] is None or r["time"] > now:
            r["time"] = now
        r["tok"] = tokens(r["title"], r["lang"])
        r["key"] = keyterms(r["title"], r["lang"])

    clusters = []
    for r in sorted(raw, key=lambda x: (not x["top"], -x["time"])):
        th = 0.34 if r["lang"] == "ja" else 0.4
        best, best_s = None, 0.0
        for c in clusters:
            if c["lang"] != r["lang"]:
                continue
            s = 0.0
            for m in c["members"][:6]:
                j = jaccard(r["tok"], m["tok"])
                k = len(r["key"] & m["key"])
                if k >= 3 or (k >= 2 and j >= 0.2):
                    j = max(j, th)
                s = max(s, j)
            if s > best_s:
                best, best_s = c, s
        if best is not None and best_s >= th:
            best["members"].append(r)
        else:
            clusters.append({"lang": r["lang"], "members": [r]})

    out = []
    for c in clusters:
        ms = c["members"]
        lead = sorted(ms, key=lambda m: (m["feed"] in ("Google ニュース", "Google News"), m["feed"] == "Yahoo!トピックス", -m["time"]))[0]
        if any(is_ent(m["title"], m["publisher"], m["lang"]) for m in ms) and not any(
            m["feed"] == "NHK" and m["cat"] for m in ms
        ):
            continue
        direct = []
        for m in ms:
            if m["publisher"] not in direct and m["publisher"] not in ("Google ニュース", "Google News", "Yahoo!トピックス"):
                direct.append(m["publisher"])
        publishers = list(direct)
        for m in ms:
            for p in m["related"]:
                if p and p not in publishers:
                    publishers.append(p)
        editorial = {m["feed"] for m in ms if m["top"]}
        houses = {m["feed"] for m in ms}

        # カテゴリ：NHK・Yahoo の部門分けを最優先、次にキーワード、最後に Google の大まかな部門
        if c["lang"] == "en":
            cat = "english"
        else:
            strong = [m["cat"] for m in ms if m["cat"] and not m["cat"].startswith("~")]
            nhk = [m["cat"] for m in ms if m["feed"] == "NHK" and m["cat"]]
            weak = [m["cat"][1:] for m in ms if m["cat"] and m["cat"].startswith("~")]
            pick = nhk or strong
            if pick:
                cat = max(set(pick), key=pick.count)
            else:
                cat = classify(lead["title"], "ja") or (max(set(weak), key=weak.count) if weak else "society")

        newest = max(m["time"] for m in ms)
        first = min(m["time"] for m in ms)
        age_h = (now - newest) / 3600
        extra = max(0, len(publishers) - len(direct))
        raw_score = (4.0 * len(editorial)                    # 各社の編集部が「主要」に選んだ数
                     + 2.0 * (len(houses) - 1)               # NHK・Yahoo・Google など複数の窓口に出ているか
                     + 1.5 * math.log2(1 + len(direct))      # 自分で集めた中での報道社数
                     + 0.7 * math.log2(1 + extra))           # Google が示す関連報道の数
        score = raw_score * (0.5 ** (age_h / 30))  # 30時間で半分になる
        all_cats = [cat]
        if any(is_law(m["title"], m["lang"]) for m in ms):
            all_cats.append("law")
        seen, links = set(), []
        for m in sorted(ms, key=lambda m: m is not lead):
            if m["url"] in seen or m["publisher"] in seen:
                continue
            seen.update((m["url"], m["publisher"]))
            links.append({"source": m["publisher"], "title": m["title"], "url": m["url"]})
        out.append({
            "title": lead["title"],
            "url": lead["url"],
            "source": lead["publisher"],
            "links": links[:8],
            "publishers": publishers[:12],
            "n_sources": max(1, len(publishers)),
            "editorial": sorted(editorial),
            "time": newest,
            "first_seen": first,
            "score": round(score, 2),
            "cats": all_cats,
            "lang": c["lang"],
        })

    out.sort(key=lambda x: -x["score"])
    # 星（3段階）は言語ごとの分布から決める：上位1割が★3、上位35%までが★2
    for lang in ("ja", "en"):
        scores = sorted((x["score"] for x in out if x["lang"] == lang), reverse=True)
        if not scores:
            continue
        s3 = scores[min(len(scores) - 1, int(len(scores) * 0.10))]
        s2 = scores[min(len(scores) - 1, int(len(scores) * 0.35))]
        for x in out:
            if x["lang"] == lang:
                x["stars"] = 3 if x["score"] >= s3 else 2 if x["score"] >= s2 else 1
    for i, x in enumerate(out):
        x["id"] = f"n{i}"
    return out


def main():
    now = int(time.time())
    raw, status = [], []
    for f in FEEDS:
        try:
            items, ok, n = fetch(f)
            raw.extend(items)
            status.append({"name": f[0], "url": f[1], "ok": ok, "count": n})
            print(f"{'OK ' if ok else 'NG '} {n:3d} {f[0]} {f[1]}", file=sys.stderr)
        except Exception as ex:  # 1つのサイトが落ちていても全体は止めない
            status.append({"name": f[0], "url": f[1], "ok": False, "count": 0, "error": str(ex)[:200]})
            print(f"ERR {f[0]} {f[1]}: {ex}", file=sys.stderr)
    items = build(raw, now)
    # カテゴリごとに上位だけ残す（ファイルを軽くするため）
    keep, per = set(), {}
    for x in items:
        for c in x["cats"] + (["top"] if x["lang"] == "ja" else []):
            if per.get(c, 0) < 40:
                per[c] = per.get(c, 0) + 1
                keep.add(x["id"])
    items = [x for x in items if x["id"] in keep]
    data = {
        "generated_at": datetime.fromtimestamp(now, timezone.utc).isoformat(),
        "categories": CATEGORIES,
        "items": items,
        "feeds": status,
    }
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fp:
        json.dump(data, fp, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {len(items)} stories to {OUT}", file=sys.stderr)
    for c in CATEGORIES:  # 確認用：各カテゴリの上位をログに出す
        sel = [x for x in items if (x["lang"] == "ja" if c["id"] == "top" else c["id"] in x["cats"])][:6]
        print(f"[{c['name']}]", file=sys.stderr)
        for x in sel:
            print(f"  {'*' * x['stars']:<3} {x['score']:5.1f} {x['n_sources']:2d}社 {x['title'][:50]}", file=sys.stderr)
    if not items:
        sys.exit("no news fetched")


if __name__ == "__main__":
    main()
