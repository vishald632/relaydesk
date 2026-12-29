-- Additive unpublished catalog. Preserve existing plan IDs, subscriptions and provider mappings.
-- Do NOT publish these until free-trial, concurrent-lease, offer eligibility, provider and renewal tests pass.
INSERT INTO subscription_plans(id,name,device_limit,technician_limit,trial_days,public,updated_at,features_json,price_minor,currency,billing_interval) VALUES
('starter_regular_month_v2','Starter Monthly',10,1,7,0,0,'{"screenBlank":false,"localInputBlock":false,"recording":false,"recordingDownload":false,"automation":false,"operations":false}',49900,'INR','month'),
('starter_regular_year_v2','Starter Annual',10,1,7,0,0,'{"screenBlank":false,"localInputBlock":false,"recording":false,"recordingDownload":false,"automation":false,"operations":false}',499900,'INR','year'),
('starter_launch_month_v2','Starter Launch Monthly',10,1,7,0,0,'{"screenBlank":false,"localInputBlock":false,"recording":false,"recordingDownload":false,"automation":false,"operations":false}',29900,'INR','month'),
('starter_launch_year_v2','Starter Launch Annual',10,1,7,0,0,'{"screenBlank":false,"localInputBlock":false,"recording":false,"recordingDownload":false,"automation":false,"operations":false}',299900,'INR','year'),
('team_regular_month_v2','Team Monthly',25,3,7,0,0,'{"automation":false,"operations":false}',99900,'INR','month'),
('team_regular_year_v2','Team Annual',25,3,7,0,0,'{"automation":false,"operations":false}',999900,'INR','year'),
('team_launch_month_v2','Team Launch Monthly',25,3,7,0,0,'{"automation":false,"operations":false}',49900,'INR','month'),
('team_launch_year_v2','Team Launch Annual',25,3,7,0,0,'{"automation":false,"operations":false}',499900,'INR','year'),
('business_regular_month_v2','Business Monthly',75,10,7,0,0,'{}',249900,'INR','month'),
('business_regular_year_v2','Business Annual',75,10,7,0,0,'{}',2499900,'INR','year'),
('business_launch_month_v2','Business Launch Monthly',75,10,7,0,0,'{}',149900,'INR','month'),
('business_launch_year_v2','Business Launch Annual',75,10,7,0,0,'{}',1499900,'INR','year'),
('trial_7d_v2','7-day Free Trial',5,1,7,0,0,'{"screenBlank":false,"localInputBlock":false,"recording":false,"recordingDownload":false,"automation":false,"operations":false}',0,'INR','month');
