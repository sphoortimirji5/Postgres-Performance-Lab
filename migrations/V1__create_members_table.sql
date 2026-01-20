-- V1__create_members_table.sql
-- Initial schema for member eligibility management

CREATE TABLE members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    eligibility_id VARCHAR(50) NOT NULL UNIQUE,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    date_of_birth DATE NOT NULL,
    gender VARCHAR(10),
    zip_code VARCHAR(10),
    enrollment_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    enrollment_start_date DATE,
    enrollment_end_date DATE,
    plan_code VARCHAR(20),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Performance indexes
CREATE INDEX CONCURRENTLY idx_members_eligibility_id ON members(eligibility_id);
CREATE INDEX CONCURRENTLY idx_members_enrollment_status ON members(enrollment_status);
CREATE INDEX CONCURRENTLY idx_members_plan_code ON members(plan_code);
CREATE INDEX CONCURRENTLY idx_members_created_at ON members(created_at);

COMMENT ON TABLE members IS 'Core member eligibility and enrollment data';
COMMENT ON COLUMN members.eligibility_id IS 'Unique identifier for member eligibility';
COMMENT ON COLUMN members.enrollment_status IS 'Values: pending, active, terminated';
