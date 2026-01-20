export interface Member {
    id: string;
    eligibility_id: string;
    first_name: string;
    last_name: string;
    date_of_birth: Date;
    gender?: string;
    zip_code?: string;
    enrollment_status: string;
    enrollment_start_date?: Date;
    enrollment_end_date?: Date;
    plan_code?: string;
    created_at: Date;
    updated_at: Date;
}
