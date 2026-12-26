// Each API import replaces device rows for the returned day and locale.
// If only a newer locale total arrived, retain the last details for recovery
// but never present them alongside this total as the current breakdown.
export const currentDevices = `(SELECT d.* FROM search_devices d
    WHERE NOT EXISTS (SELECT 1 FROM search_daily t
        WHERE t.scope=d.locale AND t.day=d.day AND t.updated_at>d.updated_at))`;

// Unversioned legacy and CSV records share a table and may even have the
// same timestamp and values. Never infer their origin or mutate them.
// Prefer one API snapshot for a whole day, not a union of country keys.
export const countrySnapshot = `WITH countries AS (
    SELECT ?1 site_key,day period,locale,country,sum(clicks) clicks,sum(impressions) impressions,
        sum(impressions*position)/nullif(sum(impressions),0) position,
        1 limited,0 incomplete,0 delayed,updated_at,1 api
    FROM ${currentDevices}
    WHERE day BETWEEN ?2 AND ?3 AND updated_at<=?5
    GROUP BY day,locale,country,updated_at
    UNION ALL
    SELECT p.site_key,p.period,p.locale,p.country,p.clicks,p.impressions,p.position,
        p.limited,p.incomplete,p.delayed,p.updated_at,0 api
    FROM growth_performance p
    WHERE p.site_key=?1 AND p.period BETWEEN ?2 AND ?3 AND p.country<>''
        AND NOT EXISTS (SELECT 1 FROM search_devices d
            WHERE d.day=p.period AND d.locale=p.locale AND d.updated_at<=?5)
        AND NOT EXISTS (SELECT 1 FROM search_daily t
            WHERE t.scope=p.locale AND t.day=p.period AND t.updated_at>p.updated_at)
) `;
