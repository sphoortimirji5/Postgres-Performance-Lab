#!/usr/bin/env ts-node
/**
 * Production Smoke Tests
 * 
 * Safe to run against production - read-only operations only.
 * Run after deployment to verify API is healthy.
 * 
 * Usage: npm run test:smoke -- --url https://your-alb-url
 */

interface SmokeTestResult {
    name: string;
    passed: boolean;
    durationMs: number;
    error?: string;
}

async function runSmokeTests(baseUrl: string): Promise<SmokeTestResult[]> {
    const results: SmokeTestResult[] = [];

    console.log(`\n=== Production Smoke Tests ===`);
    console.log(`Target: ${baseUrl}\n`);

    // Test 1: Liveness
    results.push(await runTest('Liveness Check', async () => {
        const res = await fetch(`${baseUrl}/health/live`);
        if (!res.ok) throw new Error(`Status: ${res.status}`);
        const body = await res.json();
        if (body.status !== 'ok') throw new Error(`Status: ${body.status}`);
    }));

    // Test 2: Readiness (includes DB check)
    results.push(await runTest('Readiness Check', async () => {
        const res = await fetch(`${baseUrl}/health/ready`);
        if (!res.ok) throw new Error(`Status: ${res.status}`);
        const body = await res.json();
        if (body.status !== 'ok') throw new Error(`Status: ${body.status}`);
        if (body.checks?.database !== 'connected') throw new Error('Database not connected');
    }));

    // Test 3: Members list (paginated - read only)
    results.push(await runTest('Members List (Paginated)', async () => {
        const res = await fetch(`${baseUrl}/members?limit=5`);
        if (!res.ok) throw new Error(`Status: ${res.status}`);
        const body = await res.json();
        if (!Array.isArray(body.data)) throw new Error('Expected data array');
        if (typeof body.hasMore !== 'boolean') throw new Error('Expected hasMore boolean');
    }));

    // Test 4: Members count
    results.push(await runTest('Members Count', async () => {
        const res = await fetch(`${baseUrl}/members/count`);
        if (!res.ok) throw new Error(`Status: ${res.status}`);
        const count = await res.json();
        if (typeof count !== 'number' && typeof count?.count !== 'number') {
            throw new Error('Expected count number');
        }
    }));

    // Test 5: Response time check
    results.push(await runTest('Response Time < 500ms', async () => {
        const start = Date.now();
        const res = await fetch(`${baseUrl}/health/live`);
        const duration = Date.now() - start;
        if (!res.ok) throw new Error(`Status: ${res.status}`);
        if (duration > 500) throw new Error(`Response time ${duration}ms exceeds 500ms`);
    }));

    // Print summary
    console.log('\n=== Results ===\n');
    let passed = 0;
    let failed = 0;

    results.forEach((r) => {
        const status = r.passed ? 'PASS' : 'FAIL';
        const emoji = r.passed ? '[PASS]' : '[FAIL]';
        console.log(`${emoji} ${r.name} (${r.durationMs}ms)`);
        if (r.error) console.log(`       Error: ${r.error}`);
        if (r.passed) passed++;
        else failed++;
    });

    console.log(`\nTotal: ${passed} passed, ${failed} failed`);

    return results;
}

async function runTest(name: string, testFn: () => Promise<void>): Promise<SmokeTestResult> {
    const start = Date.now();
    try {
        await testFn();
        return { name, passed: true, durationMs: Date.now() - start };
    } catch (err) {
        return {
            name,
            passed: false,
            durationMs: Date.now() - start,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

// Main
const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const baseUrl = urlIndex !== -1 ? args[urlIndex + 1] : 'http://localhost:3000';

runSmokeTests(baseUrl)
    .then((results) => {
        const allPassed = results.every((r) => r.passed);
        process.exit(allPassed ? 0 : 1);
    })
    .catch((err) => {
        console.error('Smoke tests failed:', err);
        process.exit(1);
    });
