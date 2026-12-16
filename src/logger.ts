import { LoggingWinston } from "@google-cloud/logging-winston";
import winston, { format } from "winston";
import config from "./config";

export default function getLogger(
  rateFeed: string,
  traceId: string,
): winston.Logger {
  const isCloudFunction = process.env.FUNCTION_TARGET !== undefined;
  const functionName = process.env.K_SERVICE; // Cloud Run service name (same as function name in Gen 2)
  const revision = process.env.K_REVISION; // Cloud Run revision
  // Region where the function is deployed. Gen2 doesn't set gen1's
  // FUNCTION_REGION automatically; terraform injects it (cloud-function.tf).
  const location = process.env.FUNCTION_REGION;

  const addTraceId = winston.format((info) => {
    info["logging.googleapis.com/trace"] =
      `projects/${config.GCP_PROJECT_ID}/traces/${traceId}`;
    return info;
  });

  // Prefix every message with [chain][rateFeed] so logs are easy to scan and
  // grep visually — the same values are also attached as structured labels
  // below for filtering in Logs Explorer
  const addContextPrefix = winston.format((info) => {
    info.message = `[${config.CHAIN}][${rateFeed}] ${String(info.message)}`;
    return info;
  });

  const transports: winston.transport[] = [
    // Cloud Logging transport with proper resource descriptor for Cloud Run
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nominal alias false positive: https://github.com/typescript-eslint/typescript-eslint/issues/13234
    new LoggingWinston({
      projectId: config.GCP_PROJECT_ID,
      labels: {
        rateFeed,
        chain: config.CHAIN,
      },
      // Use the Cloud Run resource descriptor for proper log correlation
      resource:
        isCloudFunction && functionName
          ? {
              type: "cloud_run_revision",
              labels: {
                project_id: config.GCP_PROJECT_ID,
                service_name: functionName,
                revision_name: revision ?? "unknown",
                location: location ?? "unknown",
              },
            }
          : undefined,
      // Don't use prefix as it gets prepended to messages in an ugly way
      useMessageField: false,
    }),
    // Console transport only when running locally, to avoid duplicate logs in GCP
    ...(!isCloudFunction
      ? [
          new winston.transports.Console({
            level: "info",
            format: format.combine(
              addContextPrefix(),
              format.timestamp(),
              format.printf((log) => {
                return `[${log.level}] ${String(log.timestamp)}: ${log.message as string}`;
              }),
            ),
          }),
        ]
      : []),
  ];

  return winston.createLogger({
    level: "info",
    format: winston.format.combine(
      addTraceId(),
      addContextPrefix(),
      winston.format.json(),
    ),
    transports,
  });
}
