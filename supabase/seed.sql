-- =============================================================================
-- DEVELOPMENT SEED DATA. Not approved company knowledge.
--
-- Contains only identifiers and names supplied in the project brief. Every project profile
-- is a DRAFT version with unknown facts left NULL / 'unknown' / 'unverified'. Nothing here is
-- published, so the chatbot cannot present any of it to customers. Website-derived drafts are
-- prepared in Phase 2 and published only after administrative verification.
-- Mirrors src/config/websites.dev.ts.
-- =============================================================================

insert into public.projects (slug) values
  ('mangalam-city'), ('bhaavbhumi'), ('suncity'),
  ('durg-trade-centre'), ('city-centre'), ('mahavir-trade-centre')
on conflict (slug) do nothing;

insert into public.knowledge_versions (scope_type, project_id, version_number, status, notes)
select 'project', p.id, 1, 'draft', 'Development placeholder. Facts pending website extraction and verification.'
from public.projects p
on conflict do nothing;

insert into public.project_profiles (knowledge_version_id, project_id, official_name, state)
select kv.id, p.id, n.official_name, null
from (values
  ('mangalam-city', 'Mangalam City'),
  ('bhaavbhumi', 'Bhaavbhumi'),
  ('suncity', 'Suncity'),
  ('durg-trade-centre', 'Durg Trade Centre'),
  ('city-centre', 'City Centre'),
  ('mahavir-trade-centre', 'Mahavir Trade Centre')
) as n (slug, official_name)
join public.projects p on p.slug = n.slug
join public.knowledge_versions kv on kv.project_id = p.id and kv.version_number = 1
on conflict do nothing;

insert into public.websites (site_key, name, display_name, welcome_message, suggested_questions,
                             branding, launcher, contact, features, allowed_origins, is_active, dev_only)
values
  ('mahavir-main', 'Mahavir Group corporate website', 'Mahavir Group Assistant',
   'Hello! I am Mahavir Group''s virtual assistant. Ask me about our projects, site visits or anything else about the company.',
   array['Which projects do you have?', 'Residential plots ke options batao', 'How can I book a site visit?'],
   '{"logoUrl": null, "primaryColor": "#1F2937", "primaryTextColor": "#FFFFFF", "isPlaceholder": true}',
   '{"position": "bottom-right", "offsetX": 20, "offsetY": 20, "label": "Chat with us"}',
   '{"phone": null, "whatsapp": null, "email": null}',
   '{"leadCapture": true, "siteVisitRequests": true, "feedback": true}',
   array['https://mahavirgroupindia.com', 'https://www.mahavirgroupindia.com'], true, false),
  ('demo-local', 'Local demo host website', 'Mahavir Group Assistant (Demo)',
   'Hello! This is the local integration demo running in mock mode.',
   array['Which projects do you have?'],
   '{"logoUrl": null, "primaryColor": "#1F2937", "primaryTextColor": "#FFFFFF", "isPlaceholder": true}',
   '{"position": "bottom-right", "offsetX": 20, "offsetY": 96, "label": "Chat with us"}',
   '{"phone": null, "whatsapp": null, "email": null}',
   '{"leadCapture": true, "siteVisitRequests": true, "feedback": true}',
   array['http://localhost:4000', 'http://127.0.0.1:4000'], true, true)
on conflict (site_key) do nothing;

insert into public.websites (site_key, name, default_project_id, display_name, welcome_message, is_active)
select n.site_key, n.name, p.id, n.name || ' Assistant',
       'Hello! I can help you with ' || n.name || ' and other Mahavir Group projects.', false
from (values
  ('mangalam-city', 'Mangalam City'), ('bhaavbhumi', 'Bhaavbhumi'), ('suncity', 'Suncity'),
  ('durg-trade-centre', 'Durg Trade Centre'), ('city-centre', 'City Centre'),
  ('mahavir-trade-centre', 'Mahavir Trade Centre')
) as n (site_key, name)
join public.projects p on p.slug = n.site_key
on conflict (site_key) do nothing;

insert into public.ai_model_configs (purpose, provider, model_id, is_active)
values ('chat_standard', 'mock', 'mock-chat-v1', true),
       ('chat_complex', 'mock', 'mock-chat-complex-v1', true),
       ('embedding', 'mock', 'mock-embedding-v1', true);
