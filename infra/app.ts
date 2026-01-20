#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { NetworkStack } from './stacks/network-stack';
import { DatabaseStack } from './stacks/database-stack';
import { ApiStack } from './stacks/api-stack';

const app = new cdk.App();

const env = {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || 'us-east-1',
};

// Network stack (VPC)
const networkStack = new NetworkStack(app, 'PostgresPerfLabNetwork', { env });

// Database stack (Aurora PostgreSQL)
const databaseStack = new DatabaseStack(app, 'PostgresPerfLabDatabase', {
    env,
    vpc: networkStack.vpc,
});

// API stack (ECS Fargate)
new ApiStack(app, 'PostgresPerfLabApi', {
    env,
    vpc: networkStack.vpc,
    dbSecret: databaseStack.dbSecret,
    dbEndpoint: databaseStack.dbEndpoint,
    dbPort: databaseStack.dbPort,
});

app.synth();
