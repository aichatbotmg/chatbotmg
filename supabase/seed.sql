-- =============================================================================
-- DEVELOPMENT SEED DATA. Not approved company knowledge.
--
-- Contains only project identifiers, website configurations and mock AI model rows.
-- No company or project facts: those are imported from knowledge-base/ by the importer.
-- Mirrors src/config/websites.dev.ts.
-- =============================================================================

insert into public.projects (slug) values
  ('bhaavbhumi'), ('durg-trade-centre'), ('mangalam-city'), ('city-centre'), ('smart-city'),
  ('suncity'), ('suncity-extension'), ('suncity-anantam'), ('suncity-samosaran'), ('mahavir-trade-centre')
on conflict (slug) do nothing;

update public.projects c set parent_project_id = p.id
from public.projects p
where p.slug = 'suncity' and c.slug in ('suncity-extension', 'suncity-anantam', 'suncity-samosaran');

-- Knowledge (profiles, units, amenities, documents, chunks) is loaded by the knowledge importer
-- from knowledge-base/preliminary (tier 'preliminary') and, later, from the approved DOCX.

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
