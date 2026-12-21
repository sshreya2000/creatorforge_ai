import type { StudioSettings, UsageRecord, VideoProject } from '../types/studio';

export const DEFAULT_SETTINGS: StudioSettings = {
  aiProviderPreference: 'vertex-ai-auto',
  ttsProviderPreference: 'gemini-tts',
  defaultLanguage: 'English',
  defaultVoice: 'Kore',
  defaultVoiceStyle: 'Clear, engaging senior software engineer explaining a technical concept',
  defaultVisualStyle: 'Modern Technical Explainer',
  defaultSubtitlePosition: 'bottom',
  defaultSubtitleFontScale: 1,
  monthlyBudgetUsd: 100,
  maxRetriesPerJob: 2,
  burnSubtitlesDefault: true,
  ambientMusicDefault: true,
  autoDeleteRenderedSeconds: 1800,
  gcpProjectId: '',
  gcpRegion: 'us-central1',
};

export const SAMPLE_PROJECTS: VideoProject[] = [
  {
    id: 'proj-virtual-threads',
    title: 'Java Virtual Threads in Spring Boot',
    topic: 'Explain Java Virtual Threads with a practical Spring Boot example.',
    category: 'Java & Backend Engineering',
    targetAudience: 'Java and Spring Boot backend developers',
    difficulty: 'Intermediate',
    language: 'English',
    videoType: 'YouTube Short',
    targetDurationSec: 58,
    aspectRatio: '16:9',
    visualStyle: 'Modern Technical Explainer',
    narrationVoice: 'Kore',
    narrationStyle: 'Clear, confident senior backend engineer',
    targetPlatform: 'YouTube',
    status: 'Storyboard Ready',
    createdAt: '2026-12-19T14:20:00Z',
    updatedAt: '2026-12-20T09:15:00Z',
    estimatedCostUsd: 0.042,
    exportCount: 0,
    script: {
      title: 'Java Virtual Threads in Spring Boot',
      hook: 'Ever wondered why a Spring Boot service freezes at just 200 concurrent requests even when your CPU is sitting at 10%?',
      sections: [
        {
          id: 'sec-1',
          heading: 'The Platform Thread Bottleneck',
          narration:
            'In classic Spring Boot on Tomcat, every HTTP request ties up an entire operating system thread. When a database query or downstream REST call waits on I/O, that OS thread sits completely blocked.',
          visualHint: 'Architecture diagram showing Tomcat worker pool blocking on DB and external API.',
          durationSec: 12,
        },
        {
          id: 'sec-2',
          heading: 'Enter Java 21 Virtual Threads',
          narration:
            'Java 21 virtual threads solve this with lightweight M:N scheduling managed by the JVM. When a virtual thread hits blocking I/O, it unmounts from its carrier thread so thousands of other requests keep flying.',
          visualHint: 'Comparison screen contrasting OS Platform Threads vs JVM Virtual Threads.',
          durationSec: 14,
        },
        {
          id: 'sec-3',
          heading: 'Enabling in Spring Boot 3.2+',
          narration:
            'In Spring Boot 3.2 and newer, you turn on virtual threads with a single property: spring.threads.virtual.enabled equals true. Tomcat and async executors immediately switch to virtual threads.',
          visualHint: 'Code walkthrough of application.yml and RestClient controller.',
          durationSec: 14,
        },
      ],
      conclusion:
        'Virtual threads shine for I/O-heavy microservices—just keep CPU-bound loops off them and watch out for synchronized pinning.',
      callToAction: 'Subscribe for more Java 21 and Spring Boot architecture deep dives.',
      fullText:
        'Ever wondered why a Spring Boot service freezes at just 200 concurrent requests even when your CPU is sitting at 10%? In classic Spring Boot on Tomcat, every HTTP request ties up an entire operating system thread. When a database query or downstream REST call waits on I/O, that OS thread sits completely blocked. Java 21 virtual threads solve this with lightweight M:N scheduling managed by the JVM. When a virtual thread hits blocking I/O, it unmounts from its carrier thread so thousands of other requests keep flying. In Spring Boot 3.2 and newer, you turn on virtual threads with a single property: spring.threads.virtual.enabled equals true. Tomcat and async executors immediately switch to virtual threads. Virtual threads shine for I/O-heavy microservices—just keep CPU-bound loops off them and watch out for synchronized pinning.',
      estimatedTotalSec: 54,
      codeSnippetNotes: 'Uses standard Spring Boot 3.2+ virtual threads configuration and RestClient.',
      generatedAt: '2026-12-19T14:22:00Z',
      modelUsed: 'gemini-helium',
      providerUsed: 'vertex-ai',
      tokenUsage: { inputTokens: 612, outputTokens: 890 },
    },
    scenes: [
      {
        id: 'vt-1',
        order: 1,
        title: 'Why Spring Boot Stalls on I/O',
        narrationText:
          'Ever wondered why a Spring Boot service freezes at just two hundred concurrent requests even when your CPU sits at ten percent?',
        estimatedDurationSec: 9,
        visualType: 'title_intro',
        visualDescription: 'Bold title card with subtle technical grid and hook statement.',
        onScreenText: ['Java Virtual Threads', 'Spring Boot 3.2+ · Project Loom', 'Scale I/O without reactive complexity'],
        animationInstructions: 'Fade title in, reveal subtitle and metric accent.',
        transition: 'fade',
        highlightKeywords: ['Spring Boot', '200', 'CPU', 'Java'],
      },
      {
        id: 'vt-2',
        order: 2,
        title: 'Platform Thread Blocking Flow',
        narrationText:
          'In classic Tomcat, every request holds an entire OS thread. Whenever it waits on PostgreSQL or a payment API, that thread stays completely blocked.',
        estimatedDurationSec: 12,
        visualType: 'architecture_diagram',
        visualDescription: 'Request flow through API Gateway, Spring Boot Tomcat pool, Redis, and PostgreSQL.',
        onScreenText: ['1 Request = 1 OS Thread', 'Blocked during I/O wait'],
        animationInstructions: 'Draw nodes progressively and animate request packets along edges.',
        transition: 'slideleft',
        highlightKeywords: ['Tomcat', 'OS thread', 'PostgreSQL', 'blocked'],
        diagram: {
          nodes: [
            { id: 'client', label: 'Clients', sublabel: '10k concurrent', role: 'client', col: 0, row: 1 },
            { id: 'gateway', label: 'API Gateway', sublabel: 'Cloud Load Balancer', role: 'gateway', col: 1, row: 1 },
            { id: 'app', label: 'Spring Boot', sublabel: '200 OS Threads', role: 'service', col: 2, row: 1 },
            { id: 'db', label: 'PostgreSQL', sublabel: '40ms I/O wait', role: 'database', col: 3, row: 0 },
            { id: 'pay', label: 'External API', sublabel: '180ms HTTP wait', role: 'external', col: 3, row: 2 },
          ],
          edges: [
            { from: 'client', to: 'gateway', label: 'HTTPS', animated: true },
            { from: 'gateway', to: 'app', label: 'queue spikes', animated: true },
            { from: 'app', to: 'db', label: 'JDBC wait', style: 'dashed', animated: true },
            { from: 'app', to: 'pay', label: 'HTTP wait', style: 'dashed', animated: true },
          ],
        },
      },
      {
        id: 'vt-3',
        order: 3,
        title: 'Platform vs Virtual Threads',
        narrationText:
          'Java 21 virtual threads are scheduled by the JVM. When blocking I/O occurs, the virtual thread unmounts cleanly so its carrier thread serves another request immediately.',
        estimatedDurationSec: 12,
        visualType: 'comparison',
        visualDescription: 'Side-by-side comparison of OS platform threads and JVM virtual threads.',
        onScreenText: ['JVM M:N Scheduling', 'Unmount on blocking I/O'],
        animationInstructions: 'Reveal left column then highlight right column benefits.',
        transition: 'wipeleft',
        highlightKeywords: ['Java 21', 'virtual threads', 'JVM', 'unmounts'],
        comparison: {
          leftTitle: 'Platform Threads',
          leftPoints: [
            '1:1 mapped to OS kernel thread',
            '~1 MB stack memory each',
            'Pool capped around 200-500',
            'Idle during JDBC or HTTP wait',
          ],
          rightTitle: 'Virtual Threads (Java 21)',
          rightPoints: [
            'M:N managed by JVM scheduler',
            'Few KB dynamic heap stack',
            'Millions active concurrently',
            'Unmounts automatically on I/O',
          ],
        },
      },
      {
        id: 'vt-4',
        order: 4,
        title: 'Enable in Spring Boot 3.2+',
        narrationText:
          'Enabling virtual threads in Spring Boot takes one line in application.yml. Your existing blocking RestClient controller code suddenly handles massive concurrency.',
        estimatedDurationSec: 13,
        visualType: 'code_walkthrough',
        visualDescription: 'Line-by-line Java 21 and Spring Boot YAML walkthrough.',
        onScreenText: ['One property flips the executor', 'Keep simple imperative code'],
        animationInstructions: 'Reveal lines progressively and glow highlighted configuration line.',
        transition: 'slideleft',
        highlightKeywords: ['application.yml', 'RestClient', 'Spring Boot'],
        codeBlock: {
          language: 'java',
          filename: 'application.yml + OrderController.java',
          code: `# application.yml
spring:
  threads:
    virtual:
      enabled: true

@RestController
@RequestMapping("/orders")
class OrderController {
  private final RestClient client;

  @GetMapping("/{id}")
  OrderDto getOrder(@PathVariable String id) {
    return client.get().uri("/api/{id}", id)
                 .retrieve().body(OrderDto.class);
  }
}`,
          highlightLines: [5, 13, 14],
          annotations: [
            { line: 5, text: 'Switches Tomcat & @Async to virtual threads' },
            { line: 14, text: 'Unmounts carrier thread during HTTP wait' },
          ],
        },
      },
      {
        id: 'vt-5',
        order: 5,
        title: 'Key Production Takeaway',
        narrationText:
          'Use virtual threads for I/O-heavy microservices, monitor synchronized pinning in older libraries, and keep CPU-heavy work on bounded pools. Subscribe for more backend deep dives.',
        estimatedDurationSec: 10,
        visualType: 'conclusion',
        visualDescription: 'Checklist summary and clean outro.',
        onScreenText: [
          'Ideal for REST, gRPC & JDBC workloads',
          'Prefer ReentrantLock over long synchronized blocks',
          'Measure throughput with realistic load tests',
        ],
        animationInstructions: 'Fade checklist items sequentially with closing CTA.',
        transition: 'fade',
        highlightKeywords: ['microservices', 'pinning', 'Subscribe'],
      },
    ],
  },
  {
    id: 'proj-redis-stampede',
    title: 'Redis Cache Stampede Explained',
    topic: 'Explain how Redis cache stampede works in Spring Boot applications.',
    category: 'Java & Backend Engineering',
    targetAudience: 'Backend and distributed systems engineers',
    difficulty: 'Advanced',
    language: 'English',
    videoType: 'YouTube Long Video',
    targetDurationSec: 72,
    aspectRatio: '16:9',
    visualStyle: 'Blueprint Architecture',
    narrationVoice: 'Charon',
    narrationStyle: 'Calm, authoritative systems architect',
    targetPlatform: 'Cross-Platform',
    status: 'Draft',
    createdAt: '2026-12-17T10:05:00Z',
    updatedAt: '2026-12-18T16:40:00Z',
    estimatedCostUsd: 0.018,
    exportCount: 0,
    scenes: [
      {
        id: 'rs-1',
        order: 1,
        title: 'The Thundering Herd Problem',
        narrationText:
          'When a hot Redis key expires at peak traffic, thousands of Spring Boot requests miss the cache at once and slam your PostgreSQL database simultaneously.',
        estimatedDurationSec: 11,
        visualType: 'title_intro',
        visualDescription: 'Opening visual introducing cache stampede mechanics.',
        onScreenText: ['Redis Cache Stampede', 'Preventing Database Collapse in Spring Boot'],
        animationInstructions: 'Clean zoom reveal of title.',
        transition: 'fade',
        highlightKeywords: ['Redis', 'expires', 'PostgreSQL'],
      },
      {
        id: 'rs-2',
        order: 2,
        title: 'Cache Miss Avalanche Architecture',
        narrationText:
          'Without mutex locking or probabilistic early expiration, every worker thread fires the exact same expensive SQL query at the primary database.',
        estimatedDurationSec: 13,
        visualType: 'database_interaction',
        visualDescription: 'Architecture diagram of Redis miss causing DB overload.',
        onScreenText: ['TTL = 0 triggers 5,000 duplicate reads'],
        animationInstructions: 'Animate red dashed miss arrows into PostgreSQL.',
        transition: 'slideleft',
        highlightKeywords: ['mutex', 'SQL', 'database'],
        diagram: {
          nodes: [
            { id: 'gw', label: 'API Gateway', sublabel: '5,000 req/sec', role: 'gateway', col: 0, row: 1 },
            { id: 'sb', label: 'Spring Boot', sublabel: 'Pod Fleet', role: 'service', col: 1, row: 1 },
            { id: 'redis', label: 'Redis Cluster', sublabel: 'KEY EXPIRED', role: 'cache', col: 2, row: 0 },
            { id: 'pg', label: 'PostgreSQL', sublabel: 'CPU 100% Spike', role: 'database', col: 3, row: 1 },
          ],
          edges: [
            { from: 'gw', to: 'sb', label: 'hot key', animated: true },
            { from: 'sb', to: 'redis', label: 'CACHE MISS', style: 'dashed', animated: true },
            { from: 'sb', to: 'pg', label: '5k queries!', animated: true },
          ],
        },
      },
      {
        id: 'rs-3',
        order: 3,
        title: 'Three Proven Mitigations',
        narrationText:
          'Fix stampedes using distributed single-flight locking, jittered TTL expiration, or background refresh-ahead workers before keys expire.',
        estimatedDurationSec: 12,
        visualType: 'step_by_step',
        visualDescription: 'Numbered 3-step mitigation guide.',
        onScreenText: ['Single-flight Lock', 'TTL Jitter', 'Refresh Ahead'],
        animationInstructions: 'Reveal step cards sequentially.',
        transition: 'wipeleft',
        highlightKeywords: ['single-flight', 'jittered TTL', 'refresh-ahead'],
        steps: [
          { number: 1, title: 'Distributed Mutex Lock', detail: 'Only 1 request queries DB; others wait or read stale value.' },
          { number: 2, title: 'Random TTL Jitter', detail: 'Add +/- 10% randomness so hot keys never expire together.' },
          { number: 3, title: 'Soft TTL Refresh-Ahead', detail: 'Recompute asynchronously before hard eviction occurs.' },
        ],
      },
    ],
  },
  {
    id: 'proj-rag-gcp',
    title: 'RAG Architecture with Vertex AI',
    topic: 'Explain Retrieval Augmented Generation (RAG) architecture on Google Cloud with Vertex AI and Vector Search.',
    category: 'Artificial Intelligence',
    targetAudience: 'AI engineers and cloud architects',
    difficulty: 'Intermediate',
    language: 'English',
    videoType: 'YouTube Short',
    targetDurationSec: 48,
    aspectRatio: '9:16',
    visualStyle: 'Modern Technical Explainer',
    narrationVoice: 'Zephyr',
    narrationStyle: 'Energetic, crisp AI educator',
    targetPlatform: 'Instagram',
    status: 'Draft',
    createdAt: '2026-12-15T18:10:00Z',
    updatedAt: '2026-12-16T08:30:00Z',
    estimatedCostUsd: 0.011,
    exportCount: 0,
    scenes: [
      {
        id: 'rag-1',
        order: 1,
        title: 'Stop LLM Hallucinations with RAG',
        narrationText:
          'Large language models cannot see your private docs. Retrieval Augmented Generation grounds every answer in real company data.',
        estimatedDurationSec: 10,
        visualType: 'title_intro',
        visualDescription: 'Vertical intro card for Reels and Shorts.',
        onScreenText: ['RAG on Google Cloud', 'Ground Gemini in private data'],
        animationInstructions: 'Fade and zoom vertical headline.',
        transition: 'fade',
        highlightKeywords: ['Retrieval', 'Gemini', 'data'],
      },
      {
        id: 'rag-2',
        order: 2,
        title: 'End-to-End Vertex AI Pipeline',
        narrationText:
          'User queries convert to embeddings, retrieve top matching chunks from Vector Search, then pass grounded context directly to Gemini on Vertex AI.',
        estimatedDurationSec: 14,
        visualType: 'architecture_diagram',
        visualDescription: 'Vertical-friendly RAG pipeline diagram.',
        onScreenText: ['Embed -> Retrieve -> Generate'],
        animationInstructions: 'Animate context packets flowing to Gemini.',
        transition: 'slideleft',
        highlightKeywords: ['embeddings', 'Vector Search', 'Vertex AI'],
        diagram: {
          nodes: [
            { id: 'u', label: 'User Query', sublabel: 'HTTPS POST', role: 'client', col: 0, row: 1 },
            { id: 'emb', label: 'Embeddings', sublabel: 'Vertex AI', role: 'ai', col: 1, row: 0 },
            { id: 'vec', label: 'Vector DB', sublabel: 'Top-K chunks', role: 'database', col: 2, row: 1 },
            { id: 'llm', label: 'Gemini', sublabel: 'Grounded prompt', role: 'ai', col: 3, row: 1 },
          ],
          edges: [
            { from: 'u', to: 'emb', label: 'vectorize', animated: true },
            { from: 'emb', to: 'vec', label: 'cosine sim', animated: true },
            { from: 'vec', to: 'llm', label: 'context', animated: true },
          ],
        },
      },
    ],
  },
];

export const SAMPLE_USAGE_RECORDS: UsageRecord[] = [
  {
    id: 'u-1',
    projectId: 'proj-virtual-threads',
    projectTitle: 'Java Virtual Threads in Spring Boot',
    operation: 'script',
    provider: 'Vertex AI / Gemini',
    units: 1502,
    unitLabel: 'tokens',
    estimatedCostUsd: 0.00063,
    isActualBilled: false,
    timestamp: '2026-12-19T14:22:00Z',
  },
  {
    id: 'u-2',
    projectId: 'proj-virtual-threads',
    projectTitle: 'Java Virtual Threads in Spring Boot',
    operation: 'storyboard',
    provider: 'Vertex AI / Gemini',
    units: 2480,
    unitLabel: 'tokens',
    estimatedCostUsd: 0.00112,
    isActualBilled: false,
    timestamp: '2026-12-19T14:24:00Z',
  },
];
