import { Pool } from 'pg';

interface PerfResult {
    name: string;
    iterations: number;
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
}

const pool = new Pool({
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432'),
    database: process.env.DATABASE_NAME || 'postgres_perf_lab',
    user: process.env.DATABASE_USER || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
});

async function measureQuery(name: string, query: string, params: any[] = [], iterations = 100): Promise<PerfResult> {
    const latencies: number[] = [];

    // Warmup
    for (let i = 0; i < 5; i++) {
        await pool.query(query, params);
    }

    // Measure
    for (let i = 0; i < iterations; i++) {
        const start = process.hrtime.bigint();
        await pool.query(query, params);
        const end = process.hrtime.bigint();
        latencies.push(Number(end - start) / 1_000_000); // Convert to ms
    }

    latencies.sort((a, b) => a - b);

    const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const p50 = latencies[Math.floor(latencies.length * 0.5)];
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    const p99 = latencies[Math.floor(latencies.length * 0.99)];

    return {
        name,
        iterations,
        avgMs: Math.round(avg * 100) / 100,
        p50Ms: Math.round(p50 * 100) / 100,
        p95Ms: Math.round(p95 * 100) / 100,
        p99Ms: Math.round(p99 * 100) / 100,
    };
}

async function runPerformanceTests() {
    console.log('=== PostgreSQL Performance Tests ===\n');

    // Get count
    const countResult = await pool.query('SELECT COUNT(*) FROM members');
    const totalMembers = parseInt(countResult.rows[0].count, 10);
    console.log(`Total members in database: ${totalMembers.toLocaleString()}\n`);

    if (totalMembers < 100000) {
        console.log('WARNING: For meaningful performance tests, seed at least 100k members.\n');
    }

    const results: PerfResult[] = [];

    // Test 1: Simple count
    console.log('Running: COUNT query...');
    results.push(await measureQuery(
        'COUNT(*)',
        'SELECT COUNT(*) FROM members',
    ));

    // Test 2: Paginated query (first page)
    console.log('Running: Paginated first page (limit 50)...');
    results.push(await measureQuery(
        'Paginated (first page)',
        'SELECT * FROM members ORDER BY created_at DESC, id DESC LIMIT 50',
    ));

    // Test 3: Paginated query with cursor (simulated deep pagination)
    console.log('Running: Paginated with cursor...');
    const cursorResult = await pool.query(
        'SELECT created_at, id FROM members ORDER BY created_at DESC, id DESC OFFSET 500000 LIMIT 1'
    );
    if (cursorResult.rows.length > 0) {
        const cursor = cursorResult.rows[0];
        results.push(await measureQuery(
            'Paginated (with cursor @500k)',
            'SELECT * FROM members WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 50',
            [cursor.created_at, cursor.id],
        ));
    }

    // Test 4: Lookup by eligibility_id
    console.log('Running: Lookup by eligibility_id...');
    results.push(await measureQuery(
        'Lookup by eligibility_id',
        'SELECT * FROM members WHERE eligibility_id = $1',
        ['ELG0000500000'],
    ));

    // Test 5: Filter by enrollment_status
    console.log('Running: Filter by enrollment_status...');
    results.push(await measureQuery(
        'Filter by enrollment_status',
        'SELECT * FROM members WHERE enrollment_status = $1 ORDER BY created_at DESC LIMIT 50',
        ['active'],
    ));

    // Test 6: EXPLAIN ANALYZE sample
    console.log('\nRunning EXPLAIN ANALYZE on paginated query...');
    const explainResult = await pool.query(
        'EXPLAIN ANALYZE SELECT * FROM members ORDER BY created_at DESC, id DESC LIMIT 50'
    );
    console.log('\nQuery Plan:');
    explainResult.rows.forEach(row => console.log('  ' + row['QUERY PLAN']));

    // Print results table
    console.log('\n=== Performance Results ===\n');
    console.log('| Query | Iterations | Avg (ms) | p50 (ms) | p95 (ms) | p99 (ms) |');
    console.log('|-------|------------|----------|----------|----------|----------|');
    results.forEach(r => {
        console.log(`| ${r.name} | ${r.iterations} | ${r.avgMs} | ${r.p50Ms} | ${r.p95Ms} | ${r.p99Ms} |`);
    });

    await pool.end();
}

runPerformanceTests()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('Performance tests failed:', err);
        process.exit(1);
    });
