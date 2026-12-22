import type { Db } from "../db";

export function createJobLeaseRepository(db: Db) {
  return {
    /**
     * Takes the lease if nobody holds it or the holder's time is up. Returns false if someone else
     * holds it. Two callers racing for a free lease cannot both win: the second waits for the first's
     * row and then finds it held.
     */
    async acquire(name: string, holder: string, until: Date, now: Date): Promise<boolean> {
      const rows = await db.$queryRaw<{ name: string }[]>`
        INSERT INTO job_leases (name, holder, held_until) VALUES (${name}, ${holder}::uuid, ${until})
        ON CONFLICT (name) DO UPDATE SET holder = EXCLUDED.holder, held_until = EXCLUDED.held_until
        WHERE job_leases.held_until <= ${now}
        RETURNING name`;
      return rows.length === 1;
    },

    /** Gives the lease back, unless it has expired and been taken over since. */
    async release(name: string, holder: string): Promise<void> {
      await db.jobLease.deleteMany({ where: { name, holder } });
    },
  };
}

export type JobLeaseRepository = ReturnType<typeof createJobLeaseRepository>;
