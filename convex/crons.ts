import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();
// Every night at 00:30 UTC (02:30 or 03:30 in Israel): delete photos no recipe uses
crons.cron('delete unused uploads', '30 0 * * *', internal.cleanup.unusedUploads, {});
export default crons;
