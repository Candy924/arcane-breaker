import asyncio, json
from playwright.async_api import async_playwright

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"
        ])
        page = await browser.new_page(viewport={"width": 800, "height": 450})
        page.set_default_timeout(90000)
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        await page.goto("http://127.0.0.1:4173/?auto=1", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=60000)
        await page.evaluate("window.__game.renderer.shadowMap.enabled=false; window.__game.renderer.setPixelRatio(1)")
        await page.wait_for_timeout(500)

        out = await page.evaluate("""() => {
            const g = window.__game;
            const b = g.city.buildings.find(x => x.name === '審判廳');
            const rows = [];
            for (const kind of ['straight', 'vertical', 'diagonal']) {
                g.reset();
                g.teleport(18, 55); g.lookAt(b.cx, 9, b.cz); g.syncCamera();
                const summary = g.cast(kind);
                for (let i = 0; i < 5; i++) g.city.update(1/60);
                const stats = g.stats();
                const frags = g.city.fragments.filter(f => f.building === b);
                const plane = frags[0]?.planes[0];
                rows.push({
                    kind,
                    cuts: stats.cuts,
                    fragments: stats.fragments,
                    pieces: stats.pieces,
                    targetFragments: frags.length,
                    plane: plane ? [+plane.n.x.toFixed(2), +plane.n.y.toFixed(2), +plane.n.z.toFixed(2)] : null,
                    sharpness: +summary.sharpness.toFixed(2),
                });
            }

            // Two separate cuts on the same building must both land.
            g.reset();
            g.teleport(18, 55); g.lookAt(b.cx, 9, b.cz); g.syncCamera();
            g.cast('straight');
            for (let i = 0; i < 4; i++) g.city.update(1/60);
            const first = g.stats();
            g.lookAt(b.cx, 4, b.cz); g.syncCamera();
            g.cast('straight');
            for (let i = 0; i < 4; i++) g.city.update(1/60);
            const second = g.stats();
            const targetFrags = g.city.fragments.filter(f => f.building === b).length;

            g.menu();
            return {
                rows,
                repeat: { first, second, targetFrags },
                menu: { started: g.state.started, stats: g.stats(), bodies: g.physics.pieceBodies.size },
            };
        }""")
        await page.wait_for_timeout(400)
        print(json.dumps({"out": out, "errors": errors}, ensure_ascii=False, indent=2))
        await browser.close()

asyncio.run(main())
