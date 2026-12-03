import asyncio, json
from playwright.async_api import async_playwright

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist", "--no-sandbox",
        ])
        page = await browser.new_page(viewport={"width": 1600, "height": 900})
        page.set_default_timeout(90000)
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        await page.goto("http://127.0.0.1:4173/?auto=1", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=60000)
        await page.wait_for_timeout(900)
        cut = await page.evaluate("""() => {
            const g = window.__game;
            g.teleport(18, 55); g.lookAt(36, 9, 36); g.syncCamera();
            const summary = g.cast('diagonal');
            for (let i = 0; i < 6; i++) g.city.update(1/60);
            if (g.ui.slashFx) g.ui.slashFx.life = 4;
            return { summary, stats: g.stats() };
        }""")
        await page.wait_for_timeout(80)
        await page.screenshot(path="screenshots/slash.png", timeout=90000, animations="disabled")

        more = await page.evaluate("""() => {
            const g = window.__game;
            g.lookAt(36, 4, 36); g.syncCamera();
            g.cast('straight');
            for (let i = 0; i < 18; i++) g.city.update(1/60);
            g.lookAt(26, 7, 34); g.syncCamera();
            g.cast('vertical');
            for (let i = 0; i < 26; i++) g.city.update(1/60);
            return { stats: g.stats() };
        }""")
        await page.wait_for_timeout(120)
        await page.screenshot(path="screenshots/collapse.png", timeout=90000, animations="disabled")
        print(json.dumps({"cut": cut, "more": more, "errors": errors}, ensure_ascii=False, indent=2))
        await browser.close()

asyncio.run(main())
