import asyncio, json
from playwright.async_api import async_playwright

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"
        ])
        page = await browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(60000)
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        await page.goto("http://127.0.0.1:4173/", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=45000)
        await page.click("#start-btn")
        await page.wait_for_timeout(700)
        # make some damage first
        await page.evaluate("""() => {
            const g = window.__game;
            g.teleport(18, 55); g.lookAt(36, 8, 36); g.syncCamera();
            g.cast('straight');
            for (let i=0;i<6;i++) g.city.update(1/60);
        }""")
        await page.evaluate("() => document.exitPointerLock()")
        await page.wait_for_timeout(500)
        pause = await page.evaluate("() => ({cls:document.getElementById('pause').className, stats:window.__game.stats()})")
        await page.click("#menu-btn")
        await page.wait_for_timeout(500)
        menu = await page.evaluate("""() => ({
            started: window.__game.state.started,
            playing: document.body.classList.contains('playing'),
            introVisibility: getComputedStyle(document.getElementById('intro')).visibility,
            introOpacity: getComputedStyle(document.getElementById('intro')).opacity,
            pause: document.getElementById('pause').className,
            stats: window.__game.stats(),
            fragments: window.__game.city.fragments.length,
        })""")
        await page.screenshot(path="tests/menu_return.png", timeout=60000, animations="disabled")
        await page.click("#start-btn")
        await page.wait_for_timeout(800)
        again = await page.evaluate("""() => ({started: window.__game.state.started, locked: !!document.pointerLockElement, playing: document.body.classList.contains('playing'), paused: window.__game.state.paused})""")
        print(json.dumps({"pause":pause, "menu":menu, "restart":again, "errors":errors}, ensure_ascii=False, indent=2))
        await browser.close()

asyncio.run(main())
