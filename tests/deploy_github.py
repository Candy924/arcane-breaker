import json
import os
import urllib.request
import urllib.error

TOKEN = os.environ["GH_TOKEN"]
OWNER = "Candy924"
REPO = "arcane-breaker"
BASE = "https://api.github.com"


def api(method, path, body=None):
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {TOKEN}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "dsh",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, json.loads(res.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            payload = json.loads(raw)
        except Exception:
            payload = {"raw": raw}
        return e.code, payload


status, existing = api("GET", f"/repos/{OWNER}/{REPO}")
if status == 200:
    print("EXISTS", existing.get("html_url"), existing.get("visibility"))
else:
    status, created = api("POST", "/user/repos", {
        "name": REPO,
        "description": "Arcane Breaker - one-blade infinite cutting sandbox (Three.js + cannon-es)",
        "homepage": f"https://{OWNER.lower()}.github.io/{REPO}/",
        "private": False,
        "has_issues": True,
        "has_projects": False,
        "has_wiki": False,
    })
    print("CREATE", status, created.get("full_name"), created.get("html_url"), created.get("visibility"))
