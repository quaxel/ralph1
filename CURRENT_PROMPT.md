# Ralph Feature Prompt

Feature: Dashboard
Source: plans/backlog/dashboard.json
feature_priority: 85

Dependency trace:
- depends_on: Foundation
- Queue check: all dependencies are satisfied for this run.

Execution rules:
- Implement only pending stories for this feature.
- Update story completion fields (`done` or `passes`) as work is completed.
- Do not add, remove, or edit any `depends_on` values in plan files.

Pending stories:
[
  {
    "id": "DASH-001",
    "story": "Pipeline dashboard ana sayfasi olustur (queue, progress, done, blocked ozetleri).",
    "acceptance_criteria": [
      "Ana ekranda tek bakista su metrikler gorunur: eligible feature sayisi, blocked feature sayisi, done feature sayisi, son run zamani.",
      "Dashboard hem terminal metin gorunumune hem basit web UI gorunumune destek verecek sekilde tasarlanir.",
      "Gorunumler plans ve ralph klasorlerindeki mevcut dosyalardan uretilir."
    ],
    "passes": false
  },
  {
    "id": "DASH-002",
    "story": "Queue durum paneli ekle: secilen feature, siradaki eligible featurelar ve siralama nedeni.",
    "acceptance_criteria": [
      "Secilen feature icin feature_priority, depends_on ve pending story sayisi gosterilir.",
      "Eligible feature listesi `feature_priority DESC, filename ASC` kuraliyla gosterilir.",
      "prd.json icin default priority -1 bilgisi panelde acikca belirtilir."
    ],
    "passes": false
  },
  {
    "id": "DASH-003",
    "story": "Dependency graph ve blocked nedenleri paneli ekle.",
    "acceptance_criteria": [
      "Her blocked feature icin depends_on listesi gosterilir.",
      "Blocked bagimliliklar `missing` ve `not done yet` olarak ayrilir.",
      "STOP_REPORT.md ile dashboard verileri tutarli olur."
    ],
    "passes": false
  },
  {
    "id": "DASH-004",
    "story": "Done takibi paneli ekle (plans/done ve index.json).",
    "acceptance_criteria": [
      "Done paneli done_feature_name, original_filename, done_at alanlarini listeler.",
      "index.json yoksa done klasorunden infer edilen kayitlar da gosterilir.",
      "Done dosyasi adindan timestamp parse edilip siralama yapilir."
    ],
    "passes": false
  },
  {
    "id": "DASH-005",
    "story": "Iteration timeline paneli ekle (progress.txt ve run ciktilari).",
    "acceptance_criteria": [
      "Timeline son N kaydi gosterir (default 50).",
      "Kayitlar tipine gore etiketlenir: run, stop, idle, error.",
      "Her kayit icin timestamp ve message net gorunur."
    ],
    "passes": false
  },
  {
    "id": "DASH-006",
    "story": "Current prompt ve AGENTS dosya gozlem paneli ekle.",
    "acceptance_criteria": [
      "CURRENT_PROMPT.md'nin ozeti dashboardda gosterilir.",
      "plans/agents/<feature>/AGENTS.md varligi ve son guncellenme zamani gosterilir.",
      "Secilen feature ile AGENTS dosyasi esitlenme kontrolu yapilir."
    ],
    "passes": false
  },
  {
    "id": "DASH-007",
    "story": "Pipeline dashboard backend endpointlerini tanimla.",
    "acceptance_criteria": [
      "Endpointler: /api/pipeline/overview, /api/pipeline/queue, /api/pipeline/blocked, /api/pipeline/done, /api/pipeline/timeline.",
      "Endpointler sadece repository dosyalarindan okunur; yazma yapmaz.",
      "Girdi dogrulamasi yapilir ve gecersiz query paramlar 400 ile doner."
    ],
    "passes": false
  },
  {
    "id": "DASH-008",
    "story": "Dosya degisimi tabanli yenileme ve cache mekanizmasi ekle.",
    "acceptance_criteria": [
      "File mtime kontrolu ile degisim yoksa cache sonucu donulur.",
      "Cache invalidation plans ve ralph altindaki ilgili dosya degisimlerinde tetiklenir.",
      "Cache hit/miss bilgisi debug loglarda gorunur."
    ],
    "passes": false
  },
  {
    "id": "DASH-009",
    "story": "Opsiyonel canli guncelleme ekle (polling veya SSE).",
    "acceptance_criteria": [
      "Varsayilan polling araligi 10s olur.",
      "SSE aktifse baglanti kopmasinda backoff yeniden baglanma kullanilir.",
      "Canli guncelleme kapaliysa manuel yenileme butonu calisir."
    ],
    "passes": false
  },
  {
    "id": "DASH-010",
    "story": "Pipeline saglik kurallari ve uyarilar ekle.",
    "acceptance_criteria": [
      "Su durumlarda uyari uret: 24 saatten eski progress kaydi, bos queue + blocked varligi, done-index bozuk JSON.",
      "Uyarilar dashboardda banner ve detay paneli ile gosterilir.",
      "Uyari kayitlari progress.txt'ye info satiri olarak yazilir."
    ],
    "passes": false
  },
  {
    "id": "DASH-011",
    "story": "Operasyonel komutlar paneli ekle (kopyalanabilir run komutlari).",
    "acceptance_criteria": [
      "Panelde en az su komutlar hazir gelir: `MAX_ITERATIONS=1 npm run ralph`, `MAX_ITERATIONS=3 npm run ralph`.",
      "Komutlar repository path ile birlikte gosterilir.",
      "Komut aciklamalari kisa ve eylem odakli olur."
    ],
    "passes": false
  },
  {
    "id": "DASH-012",
    "story": "Queue ve done verileri icin JSON export ekle.",
    "acceptance_criteria": [
      "Overview, blocked ve done panelleri JSON olarak export edilebilir.",
      "Export icerigi dashboarddaki gorunumle birebir ayni olur.",
      "Export sadece read-only datayi icerir."
    ],
    "passes": false
  },
  {
    "id": "DASH-013",
    "story": "Hata yonetimi ve dosya bozulma senaryolari icin fail-safe davranis ekle.",
    "acceptance_criteria": [
      "Eksik dosya senaryolarinda dashboard crash etmez, anlamli mesaj gosterir.",
      "JSON parse hatalarinda hangi dosyanin bozuk oldugu net raporlanir.",
      "Hata detaylari progress kaydina kisa ozet olarak yazilir."
    ],
    "passes": false
  },
  {
    "id": "DASH-014",
    "story": "Pipeline dashboard test kapsamlarini ekle.",
    "acceptance_criteria": [
      "Dependency resolution ve blocked classification icin unit testler bulunur.",
      "Done-index yok/bozuk senaryolari icin integration testler bulunur.",
      "Smoke test ile dashboard endpointleri tek komutta dogrulanir."
    ],
    "passes": false
  },
  {
    "id": "DASH-015",
    "story": "Pipeline dashboard teknik dokumantasyonunu yaz.",
    "acceptance_criteria": [
      "Veri kaynaklari (plans/prd.json, plans/backlog, plans/done/index.json, progress.txt, STOP_REPORT.md) acikca listelenir.",
      "Dashboard kurulum ve calistirma adimlari yazilir.",
      "Bilinen limitler ve operasyonel notlar eklenir."
    ],
    "passes": false
  }
]
