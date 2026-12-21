/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */
import createSMTPTransporter from '../mailer/transporter';
import type { Mail, SendMailOptions } from 'nodemailer';
import log4js from 'log4js';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { ConnectionOptions, Job, Worker } from 'bullmq';
import Redis from 'ioredis';

const logger = log4js.getLogger('MailWorker');

let defaultTransporter: Mail | undefined;
const getDefaultTransporter = (): Mail => {
  if (!defaultTransporter) {
    defaultTransporter = createSMTPTransporter();
  }
  return defaultTransporter;
};

/**
 * BullMQ job processor for the mail queue. Hands the job payload off to the
 * SMTP transporter and re-throws so BullMQ can mark the job as failed.
 *
 * Exposed as a standalone function so it can be unit tested with a stubbed
 * transporter; production code calls it via {@link startMailWorker}.
 */
export const processMailJob = async (
  job: Job<SendMailOptions>,
  mailTransporter: Pick<Mail, 'sendMail'> = getDefaultTransporter(),
): Promise<unknown> => {
  logger.info('mail_worker.process_job', { jobId: job.id });

  try {
    const info = await mailTransporter.sendMail(job.data);

    return info;
  } catch (error) {
    logger.error('mail_worker.process_job.failed', { jobId: job.id }, error);

    throw error;
  }
};

/**
 * Without an `error` listener, BullMQ crashes the process on worker errors such as a lost Redis connection.
 */
export const handleWorkerError = (err: Error): void => {
  logger.error('mail_worker.error', err);
};

/**
 * Event handler invoked when a mail job completes.
 */
export const handleJobCompleted = (job: Job<SendMailOptions>): void => {
  logger.info('mail_worker.job_completed', { jobId: job.id });
};

/**
 * Event handler invoked when a mail job fails after all retries.
 */
export const handleJobFailed = (
  job: Job<SendMailOptions> | undefined,
  err: Error,
): void => {
  logger.error('mail_worker.job_failed', { jobId: job?.id }, err);
};

export const startMailWorker = (redisConnection: Redis) => {
  applyConfiguredLogLevel(logger);
  const worker = new Worker<SendMailOptions>(
    'mail-queue',
    (job) => processMailJob(job),
    {
      connection: redisConnection as unknown as ConnectionOptions,
      concurrency: 5,
    },
  );

  worker.on('completed', handleJobCompleted);
  worker.on('failed', handleJobFailed);
  worker.on('error', handleWorkerError);

  logger.info('mail_worker.started');

  return worker;
};
