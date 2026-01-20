import { Pool } from 'pg';

interface SeedMember {
    eligibility_id: string;
    first_name: string;
    last_name: string;
    date_of_birth: string;
    gender: string;
    zip_code: string;
    enrollment_status: string;
    enrollment_start_date: string;
    enrollment_end_date: string | null;
    plan_code: string;
}

const BATCH_SIZE = 10000;
const TOTAL_MEMBERS = 1000000;

const pool = new Pool({
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432'),
    database: process.env.DATABASE_NAME || 'postgres_perf_lab',
    user: process.env.DATABASE_USER || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
});

const ENROLLMENT_STATUSES = ['pending', 'active', 'terminated'];
const GENDERS = ['male', 'female', 'other'];
const PLAN_CODES = ['BASIC', 'STANDARD', 'PREMIUM', 'PLATINUM'];

function randomDate(start: Date, end: Date): Date {
    return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}

function randomElement<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
}

function generateMember(index: number): SeedMember {
    const dob = randomDate(new Date(1940, 0, 1), new Date(2005, 11, 31));
    const enrollmentStart = randomDate(new Date(2020, 0, 1), new Date(2024, 11, 31));
    const enrollmentStatus = randomElement(ENROLLMENT_STATUSES);

    return {
        eligibility_id: `ELG${String(index).padStart(10, '0')}`,
        first_name: `FirstName${index}`,
        last_name: `LastName${index}`,
        date_of_birth: dob.toISOString().split('T')[0],
        gender: randomElement(GENDERS),
        zip_code: String(10000 + Math.floor(Math.random() * 90000)),
        enrollment_status: enrollmentStatus,
        enrollment_start_date: enrollmentStart.toISOString().split('T')[0],
        enrollment_end_date: enrollmentStatus === 'terminated'
            ? randomDate(enrollmentStart, new Date()).toISOString().split('T')[0]
            : null,
        plan_code: randomElement(PLAN_CODES),
    };
}

async function seedMembers() {
    const client = await pool.connect();

    try {
        console.log(`Starting seed of ${TOTAL_MEMBERS.toLocaleString()} members...`);
        console.log(`Batch size: ${BATCH_SIZE.toLocaleString()}`);

        const startTime = Date.now();
        let totalInserted = 0;

        for (let batch = 0; batch < TOTAL_MEMBERS / BATCH_SIZE; batch++) {
            const batchStart = batch * BATCH_SIZE;
            const members: SeedMember[] = [];

            for (let i = 0; i < BATCH_SIZE; i++) {
                members.push(generateMember(batchStart + i + 1));
            }

            // Build bulk insert query
            const values: (string | null)[] = [];
            const placeholders: string[] = [];

            members.forEach((member, idx) => {
                const offset = idx * 10;
                placeholders.push(
                    `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10})`
                );
                values.push(
                    member.eligibility_id,
                    member.first_name,
                    member.last_name,
                    member.date_of_birth,
                    member.gender,
                    member.zip_code,
                    member.enrollment_status,
                    member.enrollment_start_date,
                    member.enrollment_end_date,
                    member.plan_code,
                );
            });

            const sql = `
        INSERT INTO members (
          eligibility_id, first_name, last_name, date_of_birth,
          gender, zip_code, enrollment_status, enrollment_start_date,
          enrollment_end_date, plan_code
        ) VALUES ${placeholders.join(', ')}
      `;

            await client.query(sql, values);
            totalInserted += BATCH_SIZE;

            if (totalInserted % 100000 === 0) {
                const elapsed = (Date.now() - startTime) / 1000;
                const rate = Math.round(totalInserted / elapsed);
                console.log(
                    `Inserted ${totalInserted.toLocaleString()} / ${TOTAL_MEMBERS.toLocaleString()} ` +
                    `(${Math.round((totalInserted / TOTAL_MEMBERS) * 100)}%) - ${rate.toLocaleString()} rows/sec`
                );
            }
        }

        const totalTime = (Date.now() - startTime) / 1000;
        console.log(`\nCompleted! Inserted ${totalInserted.toLocaleString()} members in ${totalTime.toFixed(1)}s`);
        console.log(`Average rate: ${Math.round(totalInserted / totalTime).toLocaleString()} rows/sec`);

    } finally {
        client.release();
        await pool.end();
    }
}

seedMembers()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('Seed failed:', err);
        process.exit(1);
    });
