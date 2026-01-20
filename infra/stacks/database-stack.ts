import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

interface DatabaseStackProps extends cdk.StackProps {
    vpc: ec2.IVpc;
}

export class DatabaseStack extends cdk.Stack {
    public readonly dbSecret: secretsmanager.ISecret;
    public readonly dbEndpoint: string;
    public readonly dbPort: number;
    public readonly dbSecurityGroup: ec2.ISecurityGroup;

    constructor(scope: Construct, id: string, props: DatabaseStackProps) {
        super(scope, id, props);

        const { vpc } = props;

        // Security group for Aurora
        this.dbSecurityGroup = new ec2.SecurityGroup(this, 'DbSecurityGroup', {
            vpc,
            description: 'Aurora PostgreSQL security group',
            allowAllOutbound: false,
        });

        // Aurora PostgreSQL Serverless v2 cluster
        const cluster = new rds.DatabaseCluster(this, 'AuroraCluster', {
            engine: rds.DatabaseClusterEngine.auroraPostgres({
                version: rds.AuroraPostgresEngineVersion.VER_15_4,
            }),
            vpc,
            vpcSubnets: {
                subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
            },
            securityGroups: [this.dbSecurityGroup],
            defaultDatabaseName: 'postgres_perf_lab',
            credentials: rds.Credentials.fromGeneratedSecret('postgres', {
                secretName: 'postgres-perf-lab/db-credentials',
            }),
            writer: rds.ClusterInstance.serverlessV2('Writer', {
                scaleWithWriter: true,
            }),
            readers: [
                rds.ClusterInstance.serverlessV2('Reader', {
                    scaleWithWriter: true,
                }),
            ],
            serverlessV2MinCapacity: 0.5,
            serverlessV2MaxCapacity: 8,
            storageEncrypted: true,
            backup: {
                retention: cdk.Duration.days(7),
            },
            removalPolicy: cdk.RemovalPolicy.SNAPSHOT,
        });

        // Store references
        this.dbSecret = cluster.secret!;
        this.dbEndpoint = cluster.clusterEndpoint.hostname;
        this.dbPort = cluster.clusterEndpoint.port;

        // Outputs
        new cdk.CfnOutput(this, 'DbEndpoint', {
            value: this.dbEndpoint,
            description: 'Aurora cluster endpoint',
        });

        new cdk.CfnOutput(this, 'DbSecretArn', {
            value: this.dbSecret.secretArn,
            description: 'Database credentials secret ARN',
        });
    }
}
