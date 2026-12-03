import dotenv from 'dotenv';

// Deployment-injected settings take precedence; local development may use either file.
dotenv.config({path:['.env.local','.env'],quiet:true});
