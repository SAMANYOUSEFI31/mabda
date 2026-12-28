/** When cleaning after a permanent delete could not run (SqlDatabase.flushErased), it is tried again: after a minute, then twice as
 *  long each time, at most every hour. In memory only: a restart in between forgets it (docs/current/operations/backup-restore.md). */
export class EraseRetry {
  private timer: NodeJS.Timeout | undefined;
  private wait = 0;
  constructor(private readonly run: () => void, private readonly first = 60_000, private readonly most = 3_600_000) {}
  later() {
    if (this.timer) return;
    this.wait = Math.min(this.wait ? this.wait * 2 : this.first, this.most);
    this.timer = setTimeout(() => { this.timer = undefined; this.run(); }, this.wait);
    this.timer.unref(); // never keeps the process alive
  }
  done() { clearTimeout(this.timer); this.timer = undefined; this.wait = 0; }
}
