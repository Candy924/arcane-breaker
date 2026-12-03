/**
 * Cloud update watcher.
 *
 * GitHub Pages serves this static build. The deploy workflow stamps a fresh
 * version.json on every push to main. Once the page is open, this poller keeps
 * checking that file; when a newer build appears it offers a one-click reload.
 */
export class CloudUpdate {
  constructor(ui, { interval = 60000 } = {}) {
    this.ui = ui;
    this.interval = interval;
    this.current = null;
    this.timer = null;
    this.stopped = false;
  }

  async fetchVersion() {
    try {
      const res = await fetch(`./version.json?ts=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async start() {
    this.current = await this.fetchVersion();
    if (this.current?.version) {
      document.documentElement.dataset.build = this.current.version;
    }
    this.timer = setInterval(() => this.check(), this.interval);
  }

  async check() {
    if (this.stopped) return;
    const next = await this.fetchVersion();
    if (!next?.version) return;
    if (this.current?.version && next.version !== this.current.version) {
      this.stopped = true;
      clearInterval(this.timer);
      this.ui.showUpdate(next);
    }
  }
}
