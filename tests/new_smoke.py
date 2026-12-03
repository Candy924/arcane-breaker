import asyncio, json
from playwright.async_api import async_playwright

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist", "--no-sandbox",
        ])
        page = await browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(60000)
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        await page.goto("http://127.0.0.1:4173/?auto=1", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=60000)
        await page.wait_for_timeout(900)
        base = await page.evaluate("""() => {
            const g = window.__game;
            return { stats: g.stats(), buildings: g.city.buildings.length,
                     fragments: g.city.fragments.length, calls: g.renderer.info.render.calls };
        }""")
        cast = await page.evaluate("""() => {
            const g = window.__game;
            const b = g.city.buildings.find(x => x.name === '審判廳');
            g.teleport(18, 55); g.lookAt(b.cx, 9, b.cz); g.syncCamera();
            const summary = g.cast('straight');
            for (let i = 0; i < 5; i++) g.city.update(1/60);
            return { summary, stats: g.stats(), targetFragments: g.city.fragments.filter(f => f.building === b).length,
                     fragments: g.city.fragments.length };
        }""")
        print(json.dumps({"base": base, "cast": cast, "errors": errors}, ensure_ascii=False, indent=2))
        await browser.close()

asyncio.run(main())
