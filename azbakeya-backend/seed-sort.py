"""Seed one seller with four listings, then read back the order for two sort keys.

Used twice: once against the branch's API and once against main's, on the same rows, so the
before-and-after is the same data and only the code differs.
"""
import json
import sys
import urllib.request
import urllib.error
import http.cookiejar

BASE = sys.argv[1]
MODE = sys.argv[2]
SELLER = sys.argv[3] if len(sys.argv) > 3 else None

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(method, path, body=None, csrf=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if csrf:
        req.add_header("X-CSRF-Token", csrf)
    try:
        with opener.open(req) as response:
            return response.status, json.loads(response.read().decode() or "{}")
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode() or "{}")


def csrf():
    return call("GET", "/api/auth/csrf")[1]["csrfToken"]


def isbn13():
    import random
    digits = [9, 7, 8] + [random.randint(0, 9) for _ in range(9)]
    total = sum(d * (1 if i % 2 == 0 else 3) for i, d in enumerate(digits))
    digits.append((10 - total % 10) % 10)
    return "".join(str(d) for d in digits)


def register():
    email = "sortseed-%s@example.com" % __import__("uuid").uuid4().hex[:12]
    status, body = call("POST", "/api/auth/register", {
        "fullName": "Seeded Seller",
        "email": email,
        "password": "Passw0rd1",
        "accountType": "INDIVIDUAL",
        "acceptedTerms": True,
    })
    assert status == 201, (status, body)
    return {"seller": body["user"]["id"], "email": email}


def seed(seller):
    if not seller:
        # Registered here, not in another process: the session cookie lives in this one, so the
        # account and its listings have to be made by the same run.
        seller = register()["seller"]
    # The account is verified here rather than in the caller: the session cookie lives in this
    # process, so registering and listing have to happen in one run.
    import subprocess
    subprocess.run([
        __import__("os").path.expanduser("~/.local/lib/python3.10/site-packages/pgserver/pginstall/bin/psql"),
        "-h", "127.0.0.1", "-p", "5433", "-U", "postgres", "-d", __import__("os").environ.get("SEED_DB", "azbakeya"), "-q", "-c",
        "update auth.users set email_verified_at = now() where id = '%s'" % seller,
    ], check=True)
    token = csrf()
    locations = call("GET", "/api/locations/governorates")[1]
    governorate = locations["items"][0]["id"]
    districts = call("GET", "/api/locations/governorates/%s/districts" % governorate)[1]
    district = districts["items"][0]["id"]

    suffix = __import__("os").environ.get("TITLE_SUFFIX", "")
    rows = [
        # title, price, pages, year, fields filled
        ("رفيع" + suffix, 20, 200, 2010, 1),
        ("سبعة من ثمانية" + suffix, 90, 200, 1999, 7),
        ("كامل رخيص" + suffix, 350, 200, 2001, 8),
        ("كامل غالي" + suffix, 400, 200, 2010, 8),
    ]
    made = []
    for title, price, pages, year, fields in rows:
        payload = {
            "title": title,
            "authorText": "نجيب محفوظ" if fields >= 1 else None,
            "description": "نسخة جيدة" if fields >= 2 else None,
            "coverUrl": "https://example.com/cover.jpg" if fields >= 3 else None,
            "isbn13": isbn13() if fields >= 4 else None,
            "publisher": "دار الشروق" if fields >= 5 else None,
            "pageCount": pages if fields >= 6 else None,
            "publicationYear": year if fields >= 7 else None,
            "edition": "الطبعة الأولى" if fields >= 8 else None,
            "language": "ar",
            "genreId": 1,
            "governorateId": governorate,
            "districtId": district,
            "listingType": "SALE",
            "condition": "GOOD",
            "priceEgp": price,
            "quantity": 1,
            "sourceMethod": "PHOTO_MANUAL",
        }
        status, body = call("POST", "/api/listings", payload, csrf())
        assert status == 201, (title, status, body)
        listing = body["listing"]["id"]
        status, body = call("POST", "/api/listings/%s/status" % listing, {"status": "ACTIVE"}, csrf())
        assert status == 200, (title, status, body)
        made.append({"id": listing, "title": title, "price": price, "year": year, "fields": fields})

    print(json.dumps({"seller": seller, "rows": made}, ensure_ascii=False))


def query():
    for sort in ("price_asc", "published_desc"):
        status, body = call("GET", "/api/listings?sellerId=%s&sort=%s&pageSize=50" % (SELLER, sort))
        if status != 200:
            print("%-15s refused: %s %s" % (sort, status, json.dumps(body.get("errors", body), ensure_ascii=False)))
            continue
        order = [(item["title"], item["priceEgp"], item["publicationYear"]) for item in body["items"]]
        print("%-15s %s" % (sort, json.dumps(order, ensure_ascii=False)))


if MODE == "register":
    print(json.dumps(register()))
elif MODE == "seed":
    seed(SELLER)
else:
    query()
