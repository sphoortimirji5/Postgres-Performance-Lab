import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ecsPatterns from 'aws-cdk-lib/aws-ecs-patterns';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

interface ApiStackProps extends cdk.StackProps {
    vpc: ec2.IVpc;
    dbSecret: secretsmanager.ISecret;
    dbEndpoint: string;
    dbPort: number;
}

export class ApiStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props: ApiStackProps) {
        super(scope, id, props);

        const { vpc, dbSecret, dbEndpoint, dbPort } = props;

        // ECS Cluster
        const cluster = new ecs.Cluster(this, 'Cluster', {
            vpc,
            containerInsights: true,
        });

        // Fargate service with ALB
        const fargateService = new ecsPatterns.ApplicationLoadBalancedFargateService(
            this,
            'FargateService',
            {
                cluster,
                memoryLimitMiB: 1024,
                cpu: 512,
                desiredCount: 2,
                taskImageOptions: {
                    image: ecs.ContainerImage.fromAsset('..', {
                        file: 'Dockerfile',
                    }),
                    containerPort: 3000,
                    environment: {
                        NODE_ENV: 'production',
                        PORT: '3000',
                        DATABASE_HOST: dbEndpoint,
                        DATABASE_PORT: String(dbPort),
                        DATABASE_NAME: 'postgres_perf_lab',
                        DATABASE_SSL: 'true',
                        LOG_LEVEL: 'info',
                        LOG_PRETTY: 'false',
                    },
                    secrets: {
                        DATABASE_USER: ecs.Secret.fromSecretsManager(dbSecret, 'username'),
                        DATABASE_PASSWORD: ecs.Secret.fromSecretsManager(dbSecret, 'password'),
                    },
                    logDriver: ecs.LogDrivers.awsLogs({
                        streamPrefix: 'postgres-perf-lab',
                        logRetention: logs.RetentionDays.ONE_MONTH,
                    }),
                },
                publicLoadBalancer: true,
                assignPublicIp: false,
                taskSubnets: {
                    subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
                },
            },
        );

        // Configure health check
        fargateService.targetGroup.configureHealthCheck({
            path: '/health/ready',
            interval: cdk.Duration.seconds(30),
            timeout: cdk.Duration.seconds(5),
            healthyThresholdCount: 2,
            unhealthyThresholdCount: 3,
        });

        // Auto-scaling
        const scaling = fargateService.service.autoScaleTaskCount({
            minCapacity: 2,
            maxCapacity: 10,
        });

        scaling.scaleOnCpuUtilization('CpuScaling', {
            targetUtilizationPercent: 70,
            scaleInCooldown: cdk.Duration.seconds(300),
            scaleOutCooldown: cdk.Duration.seconds(60),
        });

        // Allow Fargate to connect to Aurora
        fargateService.service.connections.allowTo(
            ec2.Peer.ipv4(vpc.vpcCidrBlock),
            ec2.Port.tcp(dbPort),
            'Allow connection to Aurora',
        );

        // Outputs
        new cdk.CfnOutput(this, 'LoadBalancerDns', {
            value: fargateService.loadBalancer.loadBalancerDnsName,
            description: 'Application Load Balancer DNS',
        });

        new cdk.CfnOutput(this, 'ServiceUrl', {
            value: `http://${fargateService.loadBalancer.loadBalancerDnsName}`,
            description: 'Service URL',
        });
    }
}
