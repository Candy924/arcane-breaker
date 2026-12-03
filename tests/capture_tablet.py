import asyncio, json
from playwright.async_api import async_playwright

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist", "--no-sandbox",
        ])
        ctx = await browser.new_context(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True, device_scale_factor=2)
        page = await ctx.new_page()
        page.set_default_timeout(60000)
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        await page.goto("http://127.0.0.1:4173/?auto=1", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=60000)
        await page.wait_for_timeout(700)
        await page.screenshot(path="screenshots/tablet.png", timeout=60000, animations="disabled")
        cdp = await ctx.new_cdp_session(page)
        points = [(230, 235), (280, 222), (330, 210), (390, 196), (450, 182), (510, 168)]
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": points[0][0], "y": points[0][1], "id": 1}]})
        for x, y in points[1:]:
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y, "id": 1}]})
            await page.wait_for_timeout(24)
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        await page.wait_for_timeout(240)
        await page.screenshot(path="screenshots/tablet_cut.png", timeout=60000, animations="disabled")
        info = await page.evaluate("""() => ({stats: window.__game.stats(), touch: window.__game.player.isTouch,
            labels: [...document.querySelectorAll('.stats-grid small')].map(e => e.textContent)})""")
        print(json.dumps({"info": info, "errors": errors}, ensure_ascii=False, indent=2))
        await browser.close()

asyncio.run(main())
