"""Source-level transition plan. An unmapped service blocks regeneration."""

import csv
import json
import re
from pathlib import Path

from isolated import ROOT

out = ROOT / "docs/delivery/cloudflare"
classes = {
    "EvidenceStore": "Müşahidəni sayt, xidmət, URL və görünürlük versiyası üzrə unikal saxla. Cari vəziyyəti və vaxtı yazma anında yoxla",
    "EvidenceImport": "MFA, sayt və sessiyaya bağlı önbaxışı yalnız bir dəfə atomik istehlak et. Toplu yazı və audit eyni batch",
    "SyncWebmasterEvidence": "Eyni mühərrik, əmlak və saat üçün şərti icarə, kvota və təkrar emala davamlı yazı. Müddət bitdikdə bərpa et",
    "DiscoverReport": "Resurs və Sakit okean günü üzrə bir cəhd. Cari icarəni yoxla, gələn günləri və uğur vaxtını eyni D1 paketində yaz",
    "InspectionBudget": "Property və gün üzrə atomik kvota rezervi. Pəncərə limitini eyni tranzaksiyada yoxla",
    "AzerbaijaniDemoConfessionSeeder 2026_11_20_000001_reclassify_legacy_grief_confessions": "Yalnız hazırlıq. İstehsalda təkrar icra etmə",
    "AutomateSearch SyncSearchConsole": "UNIQUE(provider,scope) müddətli icarə və sahib versiyası. Müddət bitdikdə köhnə işi rədd et",
    "SearchInsights AdSenseReport MonthlyReports": "UNIQUE(mənbə,dövr,ölçü) və yalnız daha yeni müşahidəni yaz",
    "IndexNowDispatcher VisibilityJournal": "Hadisə və versiya üzrə UNIQUE. Şərtli claim RETURNING. ACK yalnız həmin icarəyə",
    "GuestConfessionController LegacyTransfer LegacyTransferController": "Sahib və credential_version şərti ilə UPDATE. Sirr rotasiyası, digər sessiyaların ləğvi və audit eyni batch",
    "Publication ModerationService ModerateSubtopicController SubtopicIndex ConfessionSearch": "Aktiv rəyçi, cari versiya və status yoxlaması. Versiya, indeks, görünmə və outbox bir batch",
    "ParticipationService UniqueReadCounter": "Təsdiqli cari versiya və iştirakçı açarı. UNIQUE və dəyişiklik sayına bağlı sayğac bir batch",
    "CaseTarget": "İşin, etirafın və hədəfin vəziyyətini və versiyasını qərar anında yoxla. Hədəf əlçatan deyilsə yalnız auditlə birlikdə bağla",
    "ReportService AppealService": "Açıq status və səlahiyyət şərti. Qərar, audit və görünmə hadisəsi atomik",
    "ModerationRetention": "Müddət və hüquqi saxlamanı yazma anında yoxla. Kiçik batch və davam göstəricisi",
    "ModeratorMfaService": "Aktiv hesab üzrə counter yalnız artır. Birdəfəlik uğur və audit bir batch",
    "ModerationAdminController BootstrapModeratorAdmin StaffInvitation ModeratorProfileController ModerationAssignmentController": "Cari hüquq və versiya ilə UPDATE. Son admini qoru. Tək istifadəli dəvət, sessiya ləğvi və audit bir batch",
    "EditorialCalendar BulkConfessionController BulkImportHistory": "UNIQUE(batch,sətir), vaxt, qüvvədə olan dil icazəsi və statusla şərtli dərc. Outbox eyni batch",
    "SiteIntegrationController AutomationController Planner": "Təzə MFA və aktiv adminlə konfiqurasiya versiyasını müqayisə et. Qayda və audit bir batch",
    "Engine ReviewCandidate ReviewMonitor ReviewRunner Studio": "Tapşırıq və versiya üzrə UNIQUE. Limit daxilində rezerv, icarə, yekun xərc və təkrar hadisə qoruması",
}
lookup = {name: value for names, value in classes.items() for name in names.split()}
with (out / "transactions.csv").open("w") as f:
    writer = csv.writer(f, lineterminator="\n")
    writer.writerow(["source", "line", "method", "call", "proposed_d1_rule", "port"])
    for path, n, call in json.loads((out / "inventory.json").read_text())[
        "transactions"
    ]:
        source = (ROOT / path).read_text().splitlines()
        if call not in source[n - 1]:
            raise RuntimeError("Inventory drift")
        method = re.findall(r"function (\w+)\(", "\n".join(source[:n]))[-1]
        writer.writerow([path, n, method, call, lookup[Path(path).stem], "NOT RUN"])
