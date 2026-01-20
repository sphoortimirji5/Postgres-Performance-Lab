import { Pool } from 'pg';

interface StressResult {
    name: string;
    concurrency: number;
    totalRequests: number;
    successCount: number;
    errorCount: number;
    durationMs: number;
    rps: number;
    avgLatencyMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
}

const pool = new Pool({
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432'),
    database: process.env.DATABASE_NAME || 'postgres_perf_lab',
    user: process.env.DATABASE_USER || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
    max: 50, // Max connections for stress test
});

async function runConcurrentQueries(
    name: string,
    queryFn: () => Promise<void>,
    concurrency: number,
    durationSeconds: number,
): Promise<StressResult> {
    const latencies: number[] = [];
    let successCount = 0;
    let errorCount = 0;
    let running = true;

    const startTime = Date.now();

    // Stop after duration
    setTimeout(() => {
        running = false;
    }, durationSeconds * 1000);

    // Worker function
    const worker = async () => {
        while (running) {
            const start = process.hrtime.bigint();
            try {
                await queryFn();
                const end = process.hrtime.bigint();
                latencies.push(Number(end - start) / 1_000_000);
                successCount++;
            } catch (err) {
                errorCount++;
            }
        }
    };

    // Start concurrent workers
    const workers = Array(concurrency).fill(null).map(() => worker());
    await Promise.all(workers);

    const durationMs = Date.now() - startTime;
    latencies.sort((a, b) => a - b);

    const totalRequests = successCount + errorCount;
    const rps = Math.round((successCount / durationMs) * 1000);
    const avgLatency = latencies.length > 0
        ? latencies.reduce((a, b) => a + b, 0) / latencies.length
        : 0;

    return {
        name,
        concurrency,
        totalRequests,
        successCount,
        errorCount,
        durationMs,
        rps,
        avgLatencyMs: Math.round(avgLatency * 100) / 100,
        p50Ms: latencies.length > 0 ? Math.round(latencies[Math.floor(latencies.length * 0.5)] * 100) / 100 : 0,
        p95Ms: latencies.length > 0 ? Math.round(latencies[Math.floor(latencies.length * 0.95)] * 100) / 100 : 0,
        p99Ms: latencies.length > 0 ? Math.round(latencies[Math.floor(latencies.length * 0.99)] * 100) / 100 : 0,
        maxMs: latencies.length > 0 ? Math.round(latencies[latencies.length - 1] * 100) / 100 : 0,
    };
}

async function runStressTests() {
    console.log('=== PostgreSQL Stress Tests ===\n');

    // Get count
    const countResult = await pool.query('SELECT COUNT(*) FROM members');
    const totalMembers = parseInt(countResult.rows[0].count, 10);
    console.log(`Total members: ${totalMembers.toLocaleString()}`);
    console.log(`Connection pool: max ${pool.options.max}\n`);

    if (totalMembers < 100000) {
        console.log('WARNING: Seed at least 100k members for meaningful stress tests.\n');
        console.log('Run: npm run seed:members\n');
    }

    const results: StressResult[] = [];
    const TEST_DURATION = 10; // seconds per test

    // Test 1: Paginated reads at different concurrency levels
    for (const concurrency of [1, 10, 25, 50]) {
        console.log(`Running: Paginated reads @ ${concurrency} concurrent...`);

        const result = await runConcurrentQueries(
            `Paginated (limit 50)`,
            async () => {
                await pool.query('SELECT * FROM members ORDER BY created_at DESC, id DESC LIMIT 50');
            },
            concurrency,
            TEST_DURATION,
        );

        results.push({ ...result, name: `Paginated @ ${concurrency}c` });
        console.log(`  RPS: ${result.rps}, p95: ${result.p95Ms}ms, errors: ${result.errorCount}`);
    }

    // Test 2: Point lookups at high concurrency
    console.log(`\nRunning: Point lookups @ 50 concurrent...`);
    const lookupResult = await runConcurrentQueries(
        'Lookup by eligibility_id',
        async () => {
            const randomId = `ELG${String(Math.floor(Math.random() * totalMembers) + 1).padStart(10, '0')}`;
            await pool.query('SELECT * FROM members WHERE eligibility_id = $1', [randomId]);
        },
        50,
        TEST_DURATION,
    );
    results.push({ ...lookupResult, name: 'Lookup @ 50c' });
    console.log(`  RPS: ${lookupResult.rps}, p95: ${lookupResult.p95Ms}ms`);

    // Test 3: Write stress (inserts)
    console.log(`\nRunning: Concurrent inserts @ 10 concurrent...`);
    let insertCounter = 0;
    const insertResult = await runConcurrentQueries(
        'Insert',
        async () => {
            const id = `STRESS${Date.now()}${insertCounter++}`;
            await pool.query(
                `INSERT INTO members (eligibility_id, first_name, last_name, date_of_birth, enrollment_status)
         VALUES ($1, $2, $3, $4, $5)`,
                [id, 'StressTest', 'User', '1990-01-01', 'pending'],
            );
        },
        10,
        TEST_DURATION,
    );
    results.push({ ...insertResult, name: 'Insert @ 10c' });
    console.log(`  RPS: ${insertResult.rps}, p95: ${insertResult.p95Ms}ms`);

    // Print summary table
    console.log('\n=== Stress Test Results ===\n');
    console.log('| Test | Concurrency | RPS | Avg (ms) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors |');
    console.log('|------|-------------|-----|----------|----------|----------|----------|----------|--------|');
    results.forEach(r => {
        console.log(
            `| ${r.name} | ${r.concurrency} | ${r.rps} | ${r.avgLatencyMs} | ${r.p50Ms} | ${r.p95Ms} | ${r.p99Ms} | ${r.maxMs} | ${r.errorCount} |`
        );
    });

    // Production estimates
    console.log('\n=== Production Scale Estimates ===\n');
    const maxRps = Math.max(...results.filter(r => r.name.includes('Paginated')).map(r => r.rps));
    console.log(`Local PostgreSQL peak RPS: ~${maxRps.toLocaleString()}`);
    console.log(`\nWith Aurora PostgreSQL (db.r6g.large):`);
    console.log(`  - Estimated RPS: ${(maxRps * 3).toLocaleString()} - ${(maxRps * 5).toLocaleString()}`);
    console.log(`  - With read replicas: ${(maxRps * 10).toLocaleString()}+ RPS`);
    console.log(`\nWith connection pooling (RDS Proxy):`);
    console.log(`  - 1000+ concurrent connections`);
    console.log(`  - Connection reuse reduces latency by 20-30%`);

    // Cleanup stress test data
    await pool.query("DELETE FROM members WHERE eligibility_id LIKE 'STRESS%'");

    await pool.end();
}

runStressTests()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('Stress test failed:', err);
        process.exit(1);
    });
