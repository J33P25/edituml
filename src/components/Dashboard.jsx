import React, { useState, useRef } from 'react';
import DiagramCanvas from './DiagramCanvas';
import Toolbox from './Toolbox';
import { UploadCloud, Cpu, Send, Loader2 } from 'lucide-react';

import logbookSrs from '../srs_data/1_Logbook_User_Stories_intelligence.json';
import bhavikaSrs from '../srs_data/2_SRS Doc_BHAVIKA GONDI_intelligence.json';
import sreeramSrs from '../srs_data/3_SRS_Grp6_SREERAM R_intelligence.json';
import medicoreSrs from '../srs_data/4_MediCore_HMS_SRS_intelligence.json';
import seGrpSrs from '../srs_data/5_SE_grp__intelligence.json';

/* ═══════════════════════════════════════════════════════════════════════════
   JSON helpers
═══════════════════════════════════════════════════════════════════════════ */

/** Strip markdown fences and parse JSON from Gemini's response. */
const parseGeminiJson = (rawText) => {
    console.log('[STEP 4] Raw text from Gemini:', rawText);

    const stripped = rawText
        .replace(/```(?:json)?\s*/gi, '')
        .replace(/```/g, '')
        .trim();

    console.log('[STEP 5] Stripped text:', stripped);

    let parsed;
    try {
        parsed = JSON.parse(stripped);
    } catch (e) {
        console.error('[STEP 5 FAIL] JSON.parse error:', e.message);
        throw new Error('AI returned text that could not be parsed as JSON: ' + e.message);
    }

    console.log('[STEP 6] Parsed object:', parsed);

    if (Array.isArray(parsed)) return { cells: parsed };
    if (parsed && parsed.cells && Array.isArray(parsed.cells)) return parsed;

    const nested = Object.values(parsed).find(v => v && v.cells && Array.isArray(v.cells));
    if (nested) return nested;

    throw new Error('AI returned JSON but it has no recognisable "cells" array.');
};

/** Validate every cell has the required fields. */
const validateCells = (cells) => {
    console.log('[STEP 7] Validating', cells.length, 'cells…');
    for (const cell of cells) {
        if (!cell.id || !cell.type)
            throw new Error('Cell missing id or type: ' + JSON.stringify(cell));
        if (!cell.type.toLowerCase().includes('link')) {
            if (!cell.position || !cell.size)
                throw new Error('Shape "' + cell.id + '" missing position or size.');
        }
    }
    console.log('[STEP 7] All cells valid ✓');
};

/* ═══════════════════════════════════════════════════════════════════════════
   AI Prompt Engine
═══════════════════════════════════════════════════════════════════════════ */

const detectDiagramType = (req) => {
    const l = req.toLowerCase();
    if (l.includes('use case') || l.includes('usecase') || l.includes('actor')) return 'usecase';
    if (l.includes('activity') || l.includes('workflow') || l.includes('flowchart') || l.includes('flow diagram')) return 'activity';
    if (l.includes('dfd') || l.includes('data flow') || l.includes('dataflow') || l.includes('data-flow')) return 'dfd';
    return 'generic';
};

/* Per-diagram-type rules injected into the AI system prompt */
const DIAGRAM_RULES = {

    usecase: `DIAGRAM TYPE: UML Use Case Diagram

SHAPES TO USE — use ONLY these exact "type" values:
  "uml.SystemBoundary"  — ONE large dashed rectangle enclosing all use cases
                          default size: {"width":650,"height":450}
  "uml.Actor"           — stick figure for each actor, placed OUTSIDE the boundary
                          default size: {"width":60,"height":100}
  "uml.UseCase"         — oval for each use case, placed INSIDE the boundary
                          default size: {"width":180,"height":60}
  "standard.Link"       — arrow from Actor→UseCase or UseCase→UseCase (<<include>>/<<extend>>)

LAYOUT:
  • Place actors on the LEFT side of the SystemBoundary (x ≈ 20)
  • Place use cases inside the boundary starting at x ≈ boundary.x + 120
  • Space actors 200 px apart vertically; use cases 130 px apart vertically
  • AVOID use case overlapping. Distribute use cases horizontally into multiple columns if there are more than 4.
  • SystemBoundary must start at approximately {"x":140,"y":40}

EXAMPLE (library):
{"cells":[
  {"id":"sb","type":"uml.SystemBoundary","position":{"x":120,"y":40},"size":{"width":650,"height":450},"attrs":{"label":{"text":"Library System"}}},
  {"id":"a1","type":"uml.Actor","position":{"x":20,"y":100},"size":{"width":60,"height":100},"attrs":{"label":{"text":"Student"}}},
  {"id":"a2","type":"uml.Actor","position":{"x":20,"y":300},"size":{"width":60,"height":100},"attrs":{"label":{"text":"Librarian"}}},
  {"id":"uc1","type":"uml.UseCase","position":{"x":220,"y":80},"size":{"width":180,"height":60},"attrs":{"label":{"text":"Borrow Book"}}},
  {"id":"uc2","type":"uml.UseCase","position":{"x":220,"y":200},"size":{"width":180,"height":60},"attrs":{"label":{"text":"Return Book"}}},
  {"id":"uc3","type":"uml.UseCase","position":{"x":220,"y":320},"size":{"width":180,"height":60},"attrs":{"label":{"text":"Manage Catalog"}}},
  {"id":"l1","type":"standard.Link","source":{"id":"a1"},"target":{"id":"uc1"},"attrs":{"label":{"text":""}}},
  {"id":"l2","type":"standard.Link","source":{"id":"a1"},"target":{"id":"uc2"},"attrs":{"label":{"text":""}}},
  {"id":"l3","type":"standard.Link","source":{"id":"a2"},"target":{"id":"uc3"},"attrs":{"label":{"text":""}}}
]}`,

    activity: `DIAGRAM TYPE: UML Activity Diagram

SHAPES TO USE — use ONLY these exact "type" values:
  "uml.StartNode"    — solid black circle at the very TOP (one only)
                       size: {"width":30,"height":30}
  "uml.ActionState"  — rounded rectangle for each action
                       default size: {"width":180,"height":55}
  "uml.DecisionNode" — diamond for branching
                       default size: {"width":110,"height":70}
  "uml.EndState"     — outlined circle with inner dot at the BOTTOM (one only)
                       size: {"width":36,"height":36}
  "standard.Link"    — arrow between nodes; use attrs.label.text for guard conditions

LAYOUT:
  • Flow top-to-bottom; space nodes VERY generously to prevent overlapping.
  • StartNode at top (y ≈ 40); EndState at bottom.
  • Space consecutive nodes ≈ 160–200 px apart vertically.
  • If a DecisionNode branches out, shift parallel branch actions horizontally by 250 px or more to build clean tracks.

EXAMPLE (user login):
{"cells":[
  {"id":"s","type":"uml.StartNode","position":{"x":185,"y":40},"size":{"width":30,"height":30},"attrs":{"label":{"text":""}}},
  {"id":"a1","type":"uml.ActionState","position":{"x":110,"y":140},"size":{"width":180,"height":55},"attrs":{"label":{"text":"Enter Credentials"}}},
  {"id":"d1","type":"uml.DecisionNode","position":{"x":145,"y":260},"size":{"width":110,"height":70},"attrs":{"label":{"text":"Valid?"}}},
  {"id":"a2","type":"uml.ActionState","position":{"x":110,"y":420},"size":{"width":180,"height":55},"attrs":{"label":{"text":"Grant Access"}}},
  {"id":"a3","type":"uml.ActionState","position":{"x":380,"y":320},"size":{"width":180,"height":55},"attrs":{"label":{"text":"Show Error"}}},
  {"id":"e","type":"uml.EndState","position":{"x":182,"y":560},"size":{"width":36,"height":36},"attrs":{"label":{"text":""}}},
  {"id":"l1","type":"standard.Link","source":{"id":"s"},"target":{"id":"a1"},"attrs":{"label":{"text":""}}},
  {"id":"l2","type":"standard.Link","source":{"id":"a1"},"target":{"id":"d1"},"attrs":{"label":{"text":""}}},
  {"id":"l3","type":"standard.Link","source":{"id":"d1"},"target":{"id":"a2"},"attrs":{"label":{"text":"[yes]"}}},
  {"id":"l4","type":"standard.Link","source":{"id":"d1"},"target":{"id":"a3"},"attrs":{"label":{"text":"[no]"}}},
  {"id":"l5","type":"standard.Link","source":{"id":"a2"},"target":{"id":"e"},"attrs":{"label":{"text":""}}}
]}`,

    dfd: `DIAGRAM TYPE: Data Flow Diagram (DFD)

SHAPES TO USE — use ONLY these exact "type" values:
  "dfd.ExternalEntity" — rectangle for external actors outside the system
                         default size: {"width":130,"height":65}
  "dfd.Process"        — oval for processes that transform data
                         default size: {"width":140,"height":85}
  "dfd.DataStore"      — open-ended rectangle (two parallel lines) for stored data
                         default size: {"width":180,"height":50}
  "standard.Link"      — arrow showing data flow; use attrs.label.text = data item name

LAYOUT:
  • External entities on the left/right edges.
  • Processes arranged top-to-bottom in the centre (x ≈ 280).
  • Data stores placed neatly to the right or below the processes.
  • Space consecutive processes ≈ 180 px apart vertically.
  • Leave 180 px minimum distance between interacting shapes.

EXAMPLE (online store):
{"cells":[
  {"id":"ee1","type":"dfd.ExternalEntity","position":{"x":30,"y":160},"size":{"width":130,"height":65},"attrs":{"label":{"text":"Customer"}}},
  {"id":"p1","type":"dfd.Process","position":{"x":220,"y":140},"size":{"width":140,"height":85},"attrs":{"label":{"text":"1.0 Process Order"}}},
  {"id":"p2","type":"dfd.Process","position":{"x":220,"y":360},"size":{"width":140,"height":85},"attrs":{"label":{"text":"2.0 Manage Inventory"}}},
  {"id":"ds1","type":"dfd.DataStore","position":{"x":460,"y":160},"size":{"width":180,"height":50},"attrs":{"label":{"text":"D1: Orders"}}},
  {"id":"ds2","type":"dfd.DataStore","position":{"x":460,"y":380},"size":{"width":180,"height":50},"attrs":{"label":{"text":"D2: Products"}}},
  {"id":"l1","type":"standard.Link","source":{"id":"ee1"},"target":{"id":"p1"},"attrs":{"label":{"text":"Order Request"}}},
  {"id":"l2","type":"standard.Link","source":{"id":"p1"},"target":{"id":"ds1"},"attrs":{"label":{"text":"Order Data"}}},
  {"id":"l3","type":"standard.Link","source":{"id":"p1"},"target":{"id":"p2"},"attrs":{"label":{"text":"Item Info"}}},
  {"id":"l4","type":"standard.Link","source":{"id":"p2"},"target":{"id":"ds2"},"attrs":{"label":{"text":"Stock Update"}}}
]}`,

    generic: `DIAGRAM TYPE: Generic / Class / Entity Diagram

SHAPES TO USE:
  "standard.Rectangle" — for any box, class, or entity
                         default size: {"width":160,"height":60}
  "standard.Link"      — for relationships, arrows

LAYOUT:
  • Spread out entities generously. Minimum 180 px gap.

EXAMPLE:
{"cells":[
  {"id":"a","type":"standard.Rectangle","position":{"x":80,"y":80},"size":{"width":160,"height":60},"attrs":{"label":{"text":"Entity A"}}},
  {"id":"b","type":"standard.Rectangle","position":{"x":340,"y":80},"size":{"width":160,"height":60},"attrs":{"label":{"text":"Entity B"}}},
  {"id":"l1","type":"standard.Link","source":{"id":"a"},"target":{"id":"b"},"attrs":{"label":{"text":"relates to"}}}
]}`,
};

const buildPrompt = (req, srsContext = '') => {
    const diagType = detectDiagramType(req);
    const rules = DIAGRAM_RULES[diagType];

    const RICHNESS = {
        usecase: 'Generate a COMPREHENSIVE use case diagram. Even if the prompt is short, infer ALL relevant actors (at least 3) and use cases (at least 5-6). Think about what a real-world system would need — authentication, administration, reporting, notifications, etc. Add <<include>> and <<extend>> relationships where appropriate.',
        activity: 'Generate a DETAILED activity diagram. Even if the prompt is short, infer ALL logical steps (at least 6-8 actions), include decision points with guard conditions, parallel branches where appropriate, and proper error/exception paths. Model the complete workflow, not just the happy path.',
        dfd: 'Generate a COMPREHENSIVE data flow diagram. Even if the prompt is short, infer ALL relevant external entities (at least 2), processes (at least 3-4), and data stores (at least 2-3). Show all data flows with meaningful labels. Think about what data a real system would process.',
        generic: 'Generate a DETAILED diagram with at least 4-5 entities and meaningful relationships between them. Think about what a complete system architecture would look like.',
    };

    return 'You are a JointJS UML diagram expert. Output ONLY raw JSON — no markdown, no explanation, no code fences.\n\n' +
        'Generate a diagram for: "' + req + '"\n\n' +
        (srsContext ? srsContext + '\n\n' : '') +
        (RICHNESS[diagType] || '') + '\n\n' +
        rules + '\n\n' +
        'STRICT RULES (apply to ALL diagram types):\n' +
        '1. Top-level key MUST be "cells" (array).\n' +
        '2. Every non-link cell MUST have: "id" (unique string), "type" (exact string from the list above), "position" {"x":N,"y":N}, "size" {"width":N,"height":N}.\n' +
        '3. Every link MUST have: "id", "type":"standard.Link", "source":{"id":"<id>"}, "target":{"id":"<id>"}.\n' +
        '4. Do NOT use any type string not listed above.\n' +
        '5. Space shapes so they NEVER overlap — minimum 100 px gap between bounding boxes.\n' +
        '6. Output ONLY the JSON object. No extra text whatsoever.';
};

/* ═══════════════════════════════════════════════════════════════════════════
   API config — Groq (primary) + Gemini (fallback)
═══════════════════════════════════════════════════════════════════════════ */
const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || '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';
const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || 'AIzaSyC-CCPKnSgX3Ejx9-QLnuMEYqhvPXcFL-w';

const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'];

/** Call Groq (OpenAI-compatible). */
const callGroq = async (prompt) => {
    if (!GROQ_API_KEY) throw new Error('No Groq API key configured');
    let lastMsg = 'Unknown error';
    for (const model of GROQ_MODELS) {
        for (let attempt = 0; attempt < 2; attempt++) {
            if (attempt > 0) await new Promise(r => setTimeout(r, 1000));
            try {
                const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + GROQ_API_KEY,
                    },
                    body: JSON.stringify({
                        model,
                        messages: [
                            { role: 'system', content: 'You are a JointJS UML diagram expert. Output ONLY raw JSON — no markdown, no explanation, no code fences.' },
                            { role: 'user', content: prompt },
                        ],
                        temperature: 0.1,
                        max_tokens: 4096,
                    }),
                });
                console.log('[Groq] model=' + model + ' attempt=' + attempt + ' status=' + resp.status);
                if (resp.ok) {
                    const data = await resp.json();
                    const text = data.choices?.[0]?.message?.content || '';
                    return { text, provider: 'Groq (' + model + ')' };
                }
                const errBody = await resp.json().catch(() => ({}));
                lastMsg = errBody?.error?.message || ('HTTP ' + resp.status);
                if (resp.status === 400) throw new Error(lastMsg);
                if (resp.status === 429 || resp.status === 503) continue;
                break;
            } catch (e) {
                if (e.message.includes('400')) throw e;
                lastMsg = e.message;
            }
        }
        console.warn('[Groq] skipping ' + model + ': ' + lastMsg);
    }
    throw new Error('Groq unavailable: ' + lastMsg);
};

/** Call Gemini (fallback). */
const callGemini = async (prompt) => {
    if (!GEMINI_API_KEY) throw new Error('No Gemini API key configured');
    let lastMsg = 'Unknown error';
    for (const model of GEMINI_MODELS) {
        for (let attempt = 0; attempt < 2; attempt++) {
            if (attempt > 0) await new Promise(r => setTimeout(r, 1500));
            const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + GEMINI_API_KEY;
            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.1 },
                }),
            });
            console.log('[Gemini] model=' + model + ' attempt=' + attempt + ' status=' + resp.status);
            if (resp.ok) {
                const data = await resp.json();
                const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                if (!text) {
                    const reason = data?.candidates?.[0]?.finishReason || 'unknown';
                    throw new Error('Gemini empty response (finishReason: ' + reason + ')');
                }
                return { text, provider: 'Gemini (' + model + ')' };
            }
            const errBody = await resp.json().catch(() => ({}));
            lastMsg = errBody?.error?.message || ('HTTP ' + resp.status);
            if (resp.status === 400) throw new Error(lastMsg);
            if (resp.status === 429 || resp.status === 503) continue;
            break;
        }
        console.warn('[Gemini] skipping ' + model + ': ' + lastMsg);
    }
    throw new Error('Gemini unavailable: ' + lastMsg);
};

/** Multi-provider call: Groq → Gemini. */
const callAI = async (prompt) => {
    // Try Groq first
    if (GROQ_API_KEY) {
        let lastGroqErr = '';
        try { 
            return await callGroq(prompt); 
        } catch (e) {
            console.warn('[Fallback] Groq failed:', e.message, '→ trying Gemini');
            lastGroqErr = e.message;
        }
        
        if (GEMINI_API_KEY) {
            try { 
                return await callGemini(prompt); 
            } catch (e) {
                console.error('[Fallback] Gemini failed:', e.message);
                throw new Error(`AI generation failed. Groq: ${lastGroqErr} | Gemini: ${e.message}`);
            }
        }
    }
    
    if (GEMINI_API_KEY) {
        try { return await callGemini(prompt); } catch (e) {
            throw e;
        }
    }
    throw new Error('No API keys configured. Add VITE_GROQ_API_KEY or VITE_GEMINI_API_KEY to your .env file.');
};

/* ═══════════════════════════════════════════════════════════════════════════
   Dashboard component
═══════════════════════════════════════════════════════════════════════════ */
const Dashboard = () => {
    const [jsonResult, setJsonResult]   = useState(null);
    const [prompt, setPrompt]           = useState('');
    const [loading, setLoading]         = useState(false);
    const [error, setError]             = useState(null);
    const [debugInfo, setDebugInfo]     = useState(null);
    const [activeProvider, setActiveProvider] = useState('—');
    const [isDark, setIsDark]           = useState(false);
    const [snapGrid, setSnapGrid]       = useState(true);
    const [zoom, setZoom]               = useState(100);

    const [selectedSrs, setSelectedSrs] = useState('None');
    const [customSrs, setCustomSrs]     = useState(null);
    const [liveDocs, setLiveDocs]       = useState([]);
    const [parsingStatus, setParsingStatus] = useState(null);
    const fileInputRef                  = useRef(null);

    const SRS_SAMPLES = {
        "None": null,
        "Logbook Stories": logbookSrs,
        "Bhavika Gondi SRS": bhavikaSrs,
        "Sreeram R SRS": sreeramSrs,
        "MediCore HMS": medicoreSrs,
        "SE Group SRS": seGrpSrs,
        "Custom SRS": customSrs
    };

    React.useEffect(() => {
        fetchLiveDocs();
    }, []);

    const fetchLiveDocs = async () => {
        try {
            const resp = await fetch('http://127.0.0.1:8000/api/documents');
            if (resp.ok) {
                const data = await resp.json();
                setLiveDocs(data.documents || []);
            }
        } catch (e) {
            console.warn('SRS backend offline');
        }
    };

    const pollParsingStatus = (docId) => {
        const interval = setInterval(async () => {
            try {
                const resp = await fetch(`http://127.0.0.1:8000/api/document/${docId}/status`);
                if (!resp.ok) throw new Error('Status request failed');
                const data = await resp.json();

                if (data.status === 'processing') {
                    setParsingStatus(`Parsing: ${data.stage || 'Analyzing'} (${data.percent || 0}%)`);
                } else if (data.status === 'done') {
                    clearInterval(interval);
                    setParsingStatus('Fetching model graph...');
                    const intelResp = await fetch(`http://127.0.0.1:8000/api/document/${docId}/intelligence`);
                    if (intelResp.ok) {
                        const intelData = await intelResp.json();
                        setCustomSrs(intelData);
                        setSelectedSrs('Custom SRS');
                        setParsingStatus(null);
                        setLoading(false);
                        fetchLiveDocs();
                    }
                } else if (data.status === 'error') {
                    clearInterval(interval);
                    setParsingStatus(null);
                    setLoading(false);
                    setError('SRS Clarity pipeline error: ' + data.message);
                }
            } catch (err) {
                clearInterval(interval);
                setParsingStatus(null);
                setLoading(false);
                setError('Polling backend failed.');
            }
        }, 2500);
    };

    const handleFileUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
            setLoading(true);
            setParsingStatus('Uploading PDF file...');
            try {
                const formData = new FormData();
                formData.append('file', file);

                const resp = await fetch('http://127.0.0.1:8000/api/upload', {
                    method: 'POST',
                    body: formData
                });
                if (!resp.ok) throw new Error('Upload failed');

                const data = await resp.json();
                pollParsingStatus(data.doc_id);
            } catch (err) {
                setLoading(false);
                setParsingStatus(null);
                setError('Error initializing pipeline: ' + err.message);
            }
        } else {
            const reader = new FileReader();
            reader.onload = (evt) => {
                try {
                    if (file.name.endsWith('.json')) {
                        const parsed = JSON.parse(evt.target.result);
                        if (parsed.user_stories && parsed.actors) {
                            setCustomSrs(parsed);
                            setSelectedSrs('Custom SRS');
                            setDebugInfo('Custom context mapped successfully.');
                        } else {
                            setError('Malformed payload.');
                        }
                    } else {
                        setCustomSrs({
                            actors: ['System'],
                            user_stories: [{ goal: evt.target.result.substring(0, 1200), role: 'System', raw_text: evt.target.result }]
                        });
                        setSelectedSrs('Custom SRS');
                    }
                } catch(err) {
                    setError('Error processing text document.');
                }
            };
            reader.readAsText(file);
        }
    };
    const [selectedShape, setSelectedShape] = useState(null);
    const canvasRef = useRef(null);

    /* ── Theme tokens ────────────────────────────────────────────────────── */
    const T = isDark ? {
        bg:          '#0a0e1a',
        surface:     '#111827',
        surfaceAlt:  '#1e293b',
        border:      '#334155',
        text:        '#f1f5f9',
        textMuted:   '#94a3b8',
        textSubtle:  '#64748b',
        inputBg:     '#0f172a',
        accent:      '#60a5fa',
        badgeBg:     '#064e3b',
        badgeText:   '#34d399',
        badgeBorder: '#065f46',
        errBg:       '#450a0a',
        errBorder:   '#991b1b',
        errText:     '#fca5a5',
        okBg:        '#052e16',
        okBorder:    '#065f46',
        okText:      '#6ee7b7',
    } : {
        bg:          '#f8fafc',
        surface:     '#ffffff',
        surfaceAlt:  '#f1f5f9',
        border:      '#e2e8f0',
        text:        '#1e293b',
        textMuted:   '#94a3b8',
        textSubtle:  '#64748b',
        inputBg:     '#f8fafc',
        accent:      '#2563eb',
        badgeBg:     '#f0fdf4',
        badgeText:   '#15803d',
        badgeBorder: '#bbf7d0',
        errBg:       '#fef2f2',
        errBorder:   '#fecaca',
        errText:     '#b91c1c',
        okBg:        '#f0fdf4',
        okBorder:    '#bbf7d0',
        okText:      '#15803d',
    };

    /* ── AI generate ────────────────────────────────────────────────────── */
    const handleGenerate = async () => {
        if (!prompt.trim()) { setError('Please enter a requirement first.'); return; }

        setLoading(true);
        setError(null);
        setDebugInfo(null);

        const diagType = detectDiagramType(prompt);
        console.log('─────────────────────────────────────');
        console.log('[STEP 1] Diagram type:', diagType, '| Prompt:', prompt);

        try {
            let srsContext = '';
            if (selectedSrs && selectedSrs !== 'None') {
                const data = SRS_SAMPLES[selectedSrs];
                if (data) {
                    const stories = data.user_stories || [];
                    const actors = data.actors || [];
                    srsContext = `USE THIS REQUIREMENT CONTEXT EXTRACTED VIA THE SRS CLARITY REASONING ENGINE:\n` +
                                 `Relevant Actors: ${actors.join(', ')}\n` +
                                 `Key Functional Requirements & Operations:\n` +
                                 stories.map(s => `- ${s.goal || s.raw_text} (Role: ${s.role})`).slice(0, 20).join('\n');
                }
            }
            const fullPrompt = buildPrompt(prompt, srsContext);
            const { text: rawText, provider } = await callAI(fullPrompt);
            setActiveProvider(provider);

            console.log('[STEP 3] Success via:', provider);

            const diagram = parseGeminiJson(rawText);
            validateCells(diagram.cells);

            console.log('[STEP 8] Setting diagram —', diagram.cells.length, 'cells, type:', diagType);
            setDebugInfo('Generated ' + diagram.cells.length + ' cells (' + diagType + ') via ' + provider);
            setJsonResult(diagram);

        } catch (err) {
            console.error('[FAILED]', err);
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    /* ── Toolbox → Canvas bridge ────────────────────────────────────────── */
    const handleAddShape = (type) => {
        if (canvasRef.current) { canvasRef.current.addShape(type); }
    };

    const handleSelectionChange = (info) => setSelectedShape(info);

    const handleResizeProp = (field, value) => {
        if (!selectedShape || !canvasRef.current) return;
        var v = parseInt(value, 10);
        if (isNaN(v) || v < 20) return;
        var w = field === 'width'  ? v : selectedShape.width;
        var h = field === 'height' ? v : selectedShape.height;
        canvasRef.current.resizeShape(selectedShape.id, w, h);
        setSelectedShape(function(prev) { return prev ? { ...prev, width: w, height: h } : null; });
    };

    /* ── Inline toolbar button ───────────────────────────────────────────── */
    const TBtn = ({ onClick, title, active, children }) => (
        <button
            onClick={onClick}
            title={title}
            style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                gap: '3px', padding: '5px 9px', borderRadius: '7px', cursor: 'pointer',
                fontSize: '11px', fontWeight: '600', fontFamily: 'Inter, sans-serif',
                border: active
                    ? '1.5px solid ' + T.accent
                    : '1.5px solid ' + T.border,
                background: active
                    ? (isDark ? '#1e3a5f' : '#eff6ff')
                    : (isDark ? '#1e293b' : T.surface),
                color: active ? T.accent : T.text,
                transition: 'all 0.15s',
                whiteSpace: 'nowrap',
            }}
        >
            {children}
        </button>
    );

    const Sep = () => (
        <div style={{ width: '1px', height: '20px', background: T.border, margin: '0 2px', flexShrink: 0 }} />
    );

    /* ── Render ──────────────────────────────────────────────────────────── */
    return (
        <div style={{
            display: 'flex', height: '100vh',
            background: T.bg, overflow: 'hidden',
            fontFamily: 'Inter, sans-serif',
            transition: 'background 0.2s',
        }}>



            {/* ── Toolbox ────────────────────────────────────────────────── */}
            <Toolbox onAddShape={handleAddShape} darkMode={isDark} />

            {/* ── Main canvas area ──────────────────────────────────────── */}
            <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>

                {/* ── Toolbar header ────────────────────────────────────── */}
                <header style={{
                    padding: '7px 14px',
                    background: T.surface,
                    borderBottom: '1px solid ' + T.border,
                    display: 'flex', alignItems: 'center', gap: '6px',
                    flexWrap: 'wrap', minHeight: '46px',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
                    transition: 'background 0.2s, border-color 0.2s',
                }}>
                    {/* Brand */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginRight: '12px' }}>
                        <Cpu size={18} color="#2563eb" />
                        <span style={{ fontWeight: '800', fontSize: '13px', letterSpacing: '-0.02em', color: T.text }}>
                            IntelliSpec AI
                        </span>
                    </div>

                    <Sep />

                    {/* Undo / Redo */}
                    <TBtn title="Undo (Ctrl+Z)" onClick={() => canvasRef.current && canvasRef.current.undo()}>↩ Undo</TBtn>
                    <TBtn title="Redo (Ctrl+Y)" onClick={() => canvasRef.current && canvasRef.current.redo()}>↪ Redo</TBtn>

                    <Sep />

                    {/* Zoom */}
                    <TBtn title="Zoom Out" onClick={() => canvasRef.current && canvasRef.current.zoomOut()}>−</TBtn>
                    <span style={{ fontSize: '12px', fontWeight: '700', color: T.text, minWidth: '42px', textAlign: 'center' }}>
                        {zoom}%
                    </span>
                    <TBtn title="Zoom In" onClick={() => canvasRef.current && canvasRef.current.zoomIn()}>+</TBtn>
                    <TBtn title="Fit diagram to viewport" onClick={() => canvasRef.current && canvasRef.current.fitContent()}>⊡ Fit</TBtn>
                    <TBtn title="Reset zoom to 100%" onClick={() => canvasRef.current && canvasRef.current.resetZoom()}>1:1</TBtn>

                    <Sep />

                    {/* Snap grid */}
                    <TBtn title="Toggle Snap to Grid" active={snapGrid} onClick={() => setSnapGrid(!snapGrid)}>
                        ⊞ {snapGrid ? 'Snap ON' : 'Snap OFF'}
                    </TBtn>

                    {/* Dark mode */}
                    <TBtn title="Toggle Dark Mode" active={isDark} onClick={() => setIsDark(!isDark)}>
                        {isDark ? '☀ Light' : '◐ Dark'}
                    </TBtn>

                    {/* Spacer */}
                    <div style={{ flex: 1 }} />



                </header>

                {/* ── Canvas ─────────────────────────────────────────────── */}
                <div style={{
                    flex: 1, position: 'relative', overflow: 'hidden', minHeight: 0,
                    background: isDark ? '#0f172a' : '#e5e7eb',
                }}>
                    <DiagramCanvas
                        ref={canvasRef}
                        data={jsonResult}
                        darkMode={isDark}
                        snapGrid={snapGrid}
                        onZoomChange={setZoom}
                        onSelectionChange={handleSelectionChange}
                    />


                </div>

                {/* ── Prompt footer ──────────────────────────────────────── */}
                <footer style={{
                    padding: '14px 18px',
                    background: T.surface,
                    borderTop: '1px solid ' + T.border,
                    transition: 'background 0.2s, border-color 0.2s',
                }}>
                    {/* Messages Area */}
                    <div style={{ maxWidth: '1000px', margin: '0 auto 10px' }}>
                        {error && (
                            <div style={{
                                padding: '8px 12px', borderRadius: '8px',
                                background: T.errBg, border: '1px solid ' + T.errBorder,
                                color: T.errText, fontSize: '11px', lineHeight: '1.5',
                                marginBottom: '6px',
                            }}>
                                <strong>Error:</strong> {error}
                            </div>
                        )}

                        {prompt.trim() && (
                            <div style={{
                                padding: '4px 8px', borderRadius: '6px',
                                background: T.surfaceAlt, border: '1px solid ' + T.border,
                                fontSize: '10px', color: T.textSubtle, display: 'inline-block',
                            }}>
                                Detected: <strong style={{ color: T.accent }}>{detectDiagramType(prompt).toUpperCase()}</strong>
                            </div>
                        )}
                        
                        {parsingStatus && (
                            <div style={{
                                padding: '4px 8px', borderRadius: '6px', marginLeft: '8px',
                                background: T.okBg, border: '1px solid ' + T.okBorder,
                                fontSize: '10px', color: T.okText, display: 'inline-block',
                            }}>
                                <strong>Pipeline:</strong> {parsingStatus}
                            </div>
                        )}
                    </div>

                    <div style={{ display: 'flex', gap: '10px', maxWidth: '1000px', margin: '0 auto', alignItems: 'center' }}>
                        {/* SRS Drop zone */}
                        <div 
                            onClick={() => fileInputRef.current && fileInputRef.current.click()}
                            style={{
                                border: '1.5px dashed ' + T.border, borderRadius: '12px',
                                padding: '0 14px', height: '42px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                background: T.surfaceAlt, cursor: 'pointer', flexShrink: 0, minWidth: '110px',
                                transition: 'all 0.2s'
                            }}
                            title="Upload a pre-processed SRS Clarity JSON or a requirements text file"
                        >
                            <span style={{ fontSize: '11px', color: T.textMuted, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <UploadCloud size={14} />
                                {selectedSrs === 'Custom SRS' ? 'Custom Loaded' : 'Upload SRS'}
                            </span>
                        </div>
                        <input 
                            type="file" 
                            ref={fileInputRef} 
                            style={{ display: 'none' }} 
                            onChange={handleFileUpload} 
                            accept=".json,.txt,.md"
                        />

                        {/* SRS Sample Selection Dropdown */}
                        <select
                            value={selectedSrs}
                            onChange={async (e) => {
                                const val = e.target.value;
                                setSelectedSrs(val);
                                if (val !== 'None' && val !== 'Custom SRS' && !SRS_SAMPLES[val]) {
                                    try {
                                        const resp = await fetch(`http://127.0.0.1:8000/api/document/${val}/intelligence`);
                                        if (resp.ok) {
                                            const data = await resp.json();
                                            setCustomSrs(data);
                                            setSelectedSrs('Custom SRS');
                                            setDebugInfo(`Fetched logic map for: ${val}`);
                                        }
                                    } catch (err) {
                                        console.warn('Failed to fetch pipeline intelligence maps dynamically.');
                                    }
                                }
                            }}
                            style={{
                                border: '1.5px solid ' + T.border,
                                background: T.inputBg,
                                color: T.text,
                                padding: '0 12px', height: '42px', borderRadius: '12px', outline: 'none',
                                fontSize: '12px', fontFamily: 'Inter, sans-serif', cursor: 'pointer',
                                minWidth: '150px',
                                transition: 'border-color 0.2s',
                            }}
                        >
                            <option value="None">No SRS Context</option>
                            <option value="Logbook Stories">Context: Logbook</option>
                            <option value="Bhavika Gondi SRS">Context: Bhavika Gondi</option>
                            <option value="Sreeram R SRS">Context: Sreeram R</option>
                            <option value="MediCore HMS">Context: MediCore HMS</option>
                            <option value="SE Group SRS">Context: SE Group</option>
                            {liveDocs.map(d => (
                                <option key={d.doc_id} value={d.doc_id}>Live: {d.doc_id}</option>
                            ))}
                            {customSrs && <option value="Custom SRS">Context: Uploaded</option>}
                        </select>

                        <input
                            id="diagram-prompt-input"
                            style={{
                                flex: 1,
                                border: '1.5px solid ' + T.border,
                                background: T.inputBg,
                                color: T.text,
                                padding: '11px 15px', borderRadius: '12px', outline: 'none',
                                fontSize: '13px', fontFamily: 'Inter, sans-serif',
                                transition: 'border-color 0.2s, box-shadow 0.2s',
                            }}
                            placeholder="e.g. 'Create a use case diagram for a library system'…"
                            value={prompt}
                            onChange={e => setPrompt(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && !loading && handleGenerate()}
                            onFocus={e => {
                                e.target.style.borderColor = '#2563eb';
                                e.target.style.boxShadow  = '0 0 0 3px rgba(37,99,235,0.12)';
                            }}
                            onBlur={e => {
                                e.target.style.borderColor = T.border;
                                e.target.style.boxShadow  = 'none';
                            }}
                        />
                        <button
                            id="diagram-generate-btn"
                            onClick={handleGenerate}
                            disabled={loading || !prompt.trim()}
                            style={{
                                background: (loading || !prompt.trim())
                                    ? (isDark ? '#1e293b' : '#e2e8f0')
                                    : 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                                color: (loading || !prompt.trim())
                                    ? (isDark ? '#4a5568' : '#94a3b8')
                                    : 'white',
                                border: 'none', padding: '11px 14px', borderRadius: '12px',
                                cursor: (loading || !prompt.trim()) ? 'not-allowed' : 'pointer',
                                boxShadow: (loading || !prompt.trim()) ? 'none' : '0 4px 12px rgba(37,99,235,0.35)',
                                transition: 'all 0.2s', flexShrink: 0,
                            }}
                        >
                            {loading
                                ? <Loader2 size={20} style={{ animation: 'spin 1s linear infinite' }} />
                                : <Send size={20} />
                            }
                        </button>
                    </div>
                </footer>
            </main>
        </div>
    );
};

export default Dashboard;
