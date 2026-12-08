"""CityPulse: Executive Air Quality & Weather Intelligence Dashboard."""
import pathlib
import sys

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

ROOT_DIR = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dashboard.data import (  # noqa: E402
    load_cities,
    load_daily_summary,
    load_hourly_facts,
    load_warehouse_stats,
)

st.set_page_config(
    page_title="CityPulse | Air Quality & Weather Intelligence",
    page_icon="🌍",
    layout="wide",
    initial_sidebar_state="expanded",
)

EPA_COLORS = {
    "Good": "#22C55E",
    "Moderate": "#EAB308",
    "Unhealthy for Sensitive Groups": "#F97316",
    "Unhealthy": "#EF4444",
    "Very Unhealthy": "#A855F7",
    "Hazardous": "#7F1D1D",
}
EPA_ORDER = list(EPA_COLORS.keys())

CITY_PALETTE = {
    "Delhi": "#F43F5E",
    "Kolkata": "#F59E0B",
    "Mumbai": "#06B6D4",
    "Chennai": "#8B5CF6",
    "Bengaluru": "#10B981",
}

WEATHER_LABELS = {
    "wind_speed_kmh": "Wind Speed (km/h)",
    "relative_humidity_pct": "Relative Humidity (%)",
    "temperature_c": "Temperature (°C)",
}
POLLUTANT_LABELS = {
    "us_aqi": "US AQI",
    "pm2_5_ugm3": "PM2.5 (µg/m³)",
}


def get_aqi_category(aqi: float) -> str:
    """Classify numeric US AQI into its official EPA category."""
    if aqi <= 50:
        return "Good"
    if aqi <= 100:
        return "Moderate"
    if aqi <= 150:
        return "Unhealthy for Sensitive Groups"
    if aqi <= 200:
        return "Unhealthy"
    if aqi <= 300:
        return "Very Unhealthy"
    return "Hazardous"


def inject_custom_css() -> None:
    """Apply dark-slate telemetry styling for KPI cards, banners, and tabs."""
    st.markdown(
        """
        <style>
        .block-container {
            padding-top: 1.4rem;
            padding-bottom: 2rem;
        }
        .hero-banner {
            background: linear-gradient(135deg, #111827 0%, #0F172A 60%, #082F49 100%);
            border: 1px solid #1E293B;
            border-radius: 14px;
            padding: 1.25rem 1.5rem;
            margin-bottom: 1rem;
        }
        .hero-title {
            font-size: 1.85rem;
            font-weight: 700;
            color: #F8FAFC;
            margin: 0 0 0.25rem 0;
            letter-spacing: -0.02em;
        }
        .hero-subtitle {
            color: #94A3B8;
            font-size: 0.95rem;
            margin: 0 0 0.85rem 0;
        }
        .pill-row {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5rem;
        }
        .pill {
            background: rgba(6, 182, 212, 0.12);
            border: 1px solid rgba(6, 182, 212, 0.35);
            color: #67E8F9;
            padding: 0.22rem 0.65rem;
            border-radius: 999px;
            font-size: 0.78rem;
            font-weight: 600;
        }
        .epa-legend {
            display: flex;
            flex-wrap: wrap;
            gap: 0.65rem;
            align-items: center;
            background: #111827;
            border: 1px solid #1E293B;
            border-radius: 10px;
            padding: 0.55rem 0.9rem;
            margin: 0.35rem 0 1rem 0;
            font-size: 0.78rem;
            color: #CBD5E1;
        }
        .epa-dot {
            display: inline-block;
            width: 9px;
            height: 9px;
            border-radius: 50%;
            margin-right: 5px;
        }
        div[data-testid="stMetric"] {
            background-color: #111827;
            border: 1px solid #1E293B;
            border-radius: 12px;
            padding: 0.9rem 1.05rem;
            transition: border-color 0.2s ease;
        }
        div[data-testid="stMetric"]:hover {
            border-color: #06B6D4;
        }
        .sidebar-card {
            background: #0F172A;
            border: 1px solid #1E293B;
            border-radius: 10px;
            padding: 0.85rem 0.95rem;
            font-size: 0.83rem;
            color: #CBD5E1;
            line-height: 1.55;
        }
        .arch-card {
            background: #111827;
            border: 1px solid #1E293B;
            border-radius: 10px;
            padding: 0.95rem 1.1rem;
            height: 100%;
        }
        .arch-title {
            color: #22D3EE;
            font-weight: 700;
            font-size: 0.92rem;
            margin-bottom: 0.3rem;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )


def style_plotly(fig: go.Figure, height: int = 420) -> go.Figure:
    """Apply consistent dark-slate telemetry layout to any Plotly figure."""
    fig.update_layout(
        template="plotly_dark",
        height=height,
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font=dict(family="sans-serif", color="#E2E8F0"),
        margin=dict(l=16, r=16, t=44, b=16),
        legend=dict(
            orientation="h",
            yanchor="bottom",
            y=1.02,
            xanchor="right",
            x=1,
            bgcolor="rgba(0,0,0,0)",
        ),
    )
    fig.update_xaxes(gridcolor="rgba(148, 163, 184, 0.12)", zeroline=False)
    fig.update_yaxes(gridcolor="rgba(148, 163, 184, 0.12)", zeroline=False)
    return fig


@st.cache_data(ttl=300)
def cached_cities() -> pd.DataFrame:
    return load_cities()


@st.cache_data(ttl=300)
def cached_hourly() -> pd.DataFrame:
    df = load_hourly_facts()
    df["observed_date"] = pd.to_datetime(df["observed_date"]).dt.date
    df["observed_at_utc"] = pd.to_datetime(df["observed_at_utc"])
    return df


@st.cache_data(ttl=300)
def cached_daily() -> pd.DataFrame:
    df = load_daily_summary()
    df["observed_date"] = pd.to_datetime(df["observed_date"]).dt.date
    return df


@st.cache_data(ttl=300)
def cached_stats() -> pd.DataFrame:
    return load_warehouse_stats()


def render_epa_legend() -> None:
    """Render compact US EPA AQI color threshold legend."""
    bands = [
        ("Good (0–50)", "#22C55E"),
        ("Moderate (51–100)", "#EAB308"),
        ("Sensitive (101–150)", "#F97316"),
        ("Unhealthy (151–200)", "#EF4444"),
        ("Very Unhealthy (201–300)", "#A855F7"),
        ("Hazardous (301+)", "#7F1D1D"),
    ]
    items = "".join(
        f"<span><span class='epa-dot' style='background:{color};'></span>{label}</span>"
        for label, color in bands
    )
    st.markdown(
        f"<div class='epa-legend'><strong>US EPA AQI Scale:</strong> {items}</div>",
        unsafe_allow_html=True,
    )


def render_sidebar(
    cities_df: pd.DataFrame,
    hourly_df: pd.DataFrame,
    stats_df: pd.DataFrame,
) -> tuple[list[str], object, object, bool, bool]:
    """Render sidebar filters, overlay toggles, and warehouse status card."""
    st.sidebar.markdown("## Controls")

    all_cities = cities_df["city_name"].tolist()
    selected_cities = st.sidebar.multiselect(
        "Monitored Cities",
        options=all_cities,
        default=all_cities,
    )

    min_date = hourly_df["observed_date"].min()
    max_date = hourly_df["observed_date"].max()
    date_selection = st.sidebar.date_input(
        "Date Window (UTC)",
        value=(min_date, max_date),
        min_value=min_date,
        max_value=max_date,
    )
    if isinstance(date_selection, tuple) and len(date_selection) == 2:
        start_date, end_date = date_selection
    elif isinstance(date_selection, tuple) and len(date_selection) == 1:
        start_date = end_date = date_selection[0]
    else:
        start_date = end_date = date_selection

    st.sidebar.markdown("### Overlay Options")
    show_rolling = st.sidebar.toggle("Overlay 24h Rolling Avg", value=True)
    show_anomalies = st.sidebar.toggle(
        "Highlight Z-Score Anomalies (Z ≥ 2.0)", value=True
    )

    fact_row = stats_df.loc[stats_df["table_name"] == "gold.fct_hourly_air_quality"].iloc[0]
    total_gold_rows = int(stats_df["row_count"].sum())
    ingested_ts = pd.to_datetime(fact_row["max_ingested_at"]).strftime("%Y-%m-%d %H:%M UTC")

    st.sidebar.markdown("---")
    st.sidebar.markdown("### Pipeline Status")
    st.sidebar.markdown(
        f"""
        <div class="sidebar-card">
            <div><strong>Warehouse:</strong> DuckDB Gold Layer</div>
            <div><strong>Last Ingestion:</strong> {ingested_ts}</div>
            <div><strong>Total Gold Rows:</strong> {total_gold_rows:,}</div>
            <div><strong>Date Span:</strong> {min_date} → {max_date}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )
    return selected_cities, start_date, end_date, show_rolling, show_anomalies


def render_overview_tab(
    hourly_f: pd.DataFrame,
    daily_f: pd.DataFrame,
    show_rolling: bool,
    show_anomalies: bool,
) -> None:
    """Tab 1: Hourly AQI trend, city pollution leaderboard, and India map."""
    st.subheader("Hourly US AQI Trajectory")
    fig_trend = go.Figure()

    for city_name, city_df in hourly_f.groupby("city_name", sort=True):
        color = CITY_PALETTE.get(city_name, "#38BDF8")
        fig_trend.add_trace(
            go.Scatter(
                x=city_df["observed_at_utc"],
                y=city_df["us_aqi"],
                mode="lines",
                name=city_name,
                line=dict(color=color, width=2),
                hovertemplate=(
                    f"<b>{city_name}</b><br>"
                    "UTC: %{x|%Y-%m-%d %H:%M}<br>"
                    "US AQI: %{y}<extra></extra>"
                ),
            )
        )
        if show_rolling:
            fig_trend.add_trace(
                go.Scatter(
                    x=city_df["observed_at_utc"],
                    y=city_df["rolling_24h_avg_aqi"],
                    mode="lines",
                    name=f"{city_name} (24h avg)",
                    line=dict(color=color, width=1.4, dash="dot"),
                    opacity=0.65,
                    showlegend=False,
                    hovertemplate=(
                        f"<b>{city_name} 24h Avg</b><br>"
                        "UTC: %{x|%Y-%m-%d %H:%M}<br>"
                        "Rolling Avg: %{y:.1f}<extra></extra>"
                    ),
                )
            )

    if show_anomalies:
        anom_df = hourly_f[hourly_f["is_aqi_anomaly"]]
        if not anom_df.empty:
            fig_trend.add_trace(
                go.Scatter(
                    x=anom_df["observed_at_utc"],
                    y=anom_df["us_aqi"],
                    mode="markers",
                    name="Anomaly (Z ≥ 2.0)",
                    marker=dict(
                        symbol="diamond",
                        size=8,
                        color="#EF4444",
                        line=dict(width=1, color="#FEF2F2"),
                    ),
                    customdata=anom_df[["city_name", "aqi_z_score", "pm2_5_ugm3"]],
                    hovertemplate=(
                        "<b>%{customdata[0]} Anomaly</b><br>"
                        "UTC: %{x|%Y-%m-%d %H:%M}<br>"
                        "US AQI: %{y}<br>"
                        "Z-Score: %{customdata[1]:.2f}<br>"
                        "PM2.5: %{customdata[2]:.1f} µg/m³<extra></extra>"
                    ),
                )
            )

    for level, label, color in [
        (50, "Good (50)", "#22C55E"),
        (100, "Moderate (100)", "#EAB308"),
        (150, "USG (150)", "#F97316"),
        (200, "Unhealthy (200)", "#EF4444"),
    ]:
        fig_trend.add_hline(
            y=level,
            line_dash="dash",
            line_width=1,
            line_color=color,
            opacity=0.35,
            annotation_text=label,
            annotation_position="top left",
            annotation_font=dict(size=10, color=color),
        )

    fig_trend.update_layout(
        xaxis_title="Observation Timestamp (UTC)",
        yaxis_title="US AQI",
        hovermode="x unified",
    )
    st.plotly_chart(style_plotly(fig_trend, height=430), width="stretch")

    col_left, col_right = st.columns([1.05, 1.15], gap="large")

    with col_left:
        st.subheader("City Pollution Leaderboard")
        city_agg = (
            hourly_f.groupby(
                ["city_name", "region", "latitude", "longitude", "population_millions"],
                as_index=False,
            )
            .agg(
                mean_aqi=("us_aqi", "mean"),
                peak_aqi=("us_aqi", "max"),
                mean_pm2_5=("pm2_5_ugm3", "mean"),
                unhealthy_hours=("us_aqi", lambda s: int((s > 150).sum())),
            )
            .sort_values("mean_aqi", ascending=True)
        )
        city_agg["epa_band"] = city_agg["mean_aqi"].apply(get_aqi_category)
        city_agg["bar_color"] = city_agg["epa_band"].map(EPA_COLORS)
        city_agg["label"] = city_agg.apply(
            lambda r: f"Mean {r['mean_aqi']:.1f} | Peak {int(r['peak_aqi'])}", axis=1
        )

        fig_bar = go.Figure(
            go.Bar(
                x=city_agg["mean_aqi"],
                y=city_agg["city_name"],
                orientation="h",
                marker=dict(color=city_agg["bar_color"], line=dict(width=0)),
                text=city_agg["label"],
                textposition="auto",
                customdata=city_agg[["region", "epa_band", "unhealthy_hours"]],
                hovertemplate=(
                    "<b>%{y}</b> (%{customdata[0]})<br>"
                    "Mean AQI: %{x:.1f} (%{customdata[1]})<br>"
                    "Unhealthy Hours: %{customdata[2]}<extra></extra>"
                ),
            )
        )
        fig_bar.update_layout(xaxis_title="Mean US AQI", yaxis_title="")
        st.plotly_chart(style_plotly(fig_bar, height=390), width="stretch")

    with col_right:
        st.subheader("India Air Quality Spatial Map")
        map_df = (
            daily_f.groupby(
                [
                    "city_name",
                    "region",
                    "latitude",
                    "longitude",
                    "population_millions",
                    "climate_zone",
                ],
                as_index=False,
            )
            .agg(
                avg_aqi=("avg_aqi", "mean"),
                peak_aqi=("max_aqi", "max"),
                avg_pm2_5=("avg_pm2_5", "mean"),
                unhealthy_hours=("unhealthy_hours", "sum"),
            )
        )
        map_df["avg_aqi"] = map_df["avg_aqi"].round(1)
        map_df["avg_pm2_5"] = map_df["avg_pm2_5"].round(1)

        fig_map = px.scatter_map(
            map_df,
            lat="latitude",
            lon="longitude",
            size="avg_pm2_5",
            color="avg_aqi",
            hover_name="city_name",
            hover_data={
                "region": True,
                "climate_zone": True,
                "avg_aqi": ":.1f",
                "peak_aqi": True,
                "avg_pm2_5": ":.1f",
                "unhealthy_hours": True,
                "latitude": False,
                "longitude": False,
            },
            color_continuous_scale="YlOrRd",
            size_max=34,
            zoom=3.65,
            center={"lat": 21.5, "lon": 79.0},
            map_style="open-street-map",
        )
        fig_map.update_layout(
            template="plotly_dark",
            height=390,
            paper_bgcolor="rgba(0,0,0,0)",
            margin=dict(l=0, r=0, t=10, b=0),
            coloraxis_colorbar=dict(title="Mean AQI"),
        )
        st.plotly_chart(fig_map, width="stretch")


def render_weather_tab(hourly_f: pd.DataFrame) -> None:
    """Tab 2: Weather-vs-pollution correlation and diurnal heatmap."""
    col_ctrl, col_stat = st.columns([2.2, 1.0], gap="large")
    with col_ctrl:
        c1, c2 = st.columns(2)
        with c1:
            weather_col = st.selectbox(
                "Weather Variable (X-Axis)",
                options=list(WEATHER_LABELS.keys()),
                format_func=lambda k: WEATHER_LABELS[k],
            )
        with c2:
            pollutant_col = st.radio(
                "Air Quality Metric (Y-Axis)",
                options=list(POLLUTANT_LABELS.keys()),
                format_func=lambda k: POLLUTANT_LABELS[k],
                horizontal=True,
            )

    corr = float(hourly_f[weather_col].corr(hourly_f[pollutant_col]))
    direction = "inverse (higher values disperse pollution)" if corr < -0.1 else (
        "positive (tends to rise together)" if corr > 0.1 else "weak linear relationship"
    )
    with col_stat:
        st.metric(
            label="Pearson Correlation (r)",
            value=f"{corr:+.2f}",
            delta=direction,
            delta_color="off",
        )

    fig_scatter = px.scatter(
        hourly_f,
        x=weather_col,
        y=pollutant_col,
        color="city_name",
        color_discrete_map=CITY_PALETTE,
        opacity=0.68,
        hover_data=["observed_at_utc", "aqi_category", "wind_speed_kmh"],
        labels={
            weather_col: WEATHER_LABELS[weather_col],
            pollutant_col: POLLUTANT_LABELS[pollutant_col],
            "city_name": "City",
        },
        title=f"{POLLUTANT_LABELS[pollutant_col]} vs. {WEATHER_LABELS[weather_col]}",
    )
    st.plotly_chart(style_plotly(fig_scatter, height=400), width="stretch")

    st.subheader("Hourly Diurnal Cycle (Average US AQI by City & UTC Hour)")
    pivot = (
        hourly_f.pivot_table(
            index="city_name",
            columns="observed_hour_utc",
            values="us_aqi",
            aggfunc="mean",
        )
        .round(1)
    )
    fig_heat = px.imshow(
        pivot,
        aspect="auto",
        color_continuous_scale="Turbo",
        labels=dict(x="Hour of Day (UTC)", y="City", color="Mean AQI"),
        text_auto=".0f",
    )
    fig_heat.update_xaxes(dtick=1)
    st.plotly_chart(style_plotly(fig_heat, height=340), width="stretch")


def render_anomaly_tab(hourly_f: pd.DataFrame) -> None:
    """Tab 3: EPA category mix, 7-day rolling Z-score radar, and spike log."""
    col_epa, col_z = st.columns(2, gap="large")

    with col_epa:
        st.subheader("EPA Category Share by City")
        cat_counts = (
            hourly_f.groupby(["city_name", "aqi_category"], as_index=False)
            .size()
            .rename(columns={"size": "hours"})
        )
        totals = cat_counts.groupby("city_name")["hours"].transform("sum")
        cat_counts["pct"] = (cat_counts["hours"] / totals * 100).round(1)

        fig_epa = px.bar(
            cat_counts,
            x="pct",
            y="city_name",
            color="aqi_category",
            orientation="h",
            category_orders={"aqi_category": EPA_ORDER},
            color_discrete_map=EPA_COLORS,
            custom_data=["hours"],
            labels={
                "pct": "Share of Observed Hours (%)",
                "city_name": "",
                "aqi_category": "EPA Band",
            },
        )
        fig_epa.update_traces(
            hovertemplate="%{y} | %{fullData.name}: %{x:.1f}% (%{customdata[0]} hrs)<extra></extra>"
        )
        fig_epa.update_layout(barmode="stack")
        st.plotly_chart(style_plotly(fig_epa, height=380), width="stretch")

    with col_z:
        st.subheader("7-Day Rolling Z-Score Radar")
        fig_z = px.line(
            hourly_f,
            x="observed_at_utc",
            y="aqi_z_score",
            color="city_name",
            color_discrete_map=CITY_PALETTE,
            labels={
                "observed_at_utc": "Timestamp (UTC)",
                "aqi_z_score": "Rolling 7d Z-Score",
                "city_name": "City",
            },
        )
        fig_z.add_hline(
            y=2.0,
            line_dash="dash",
            line_color="#EF4444",
            line_width=1.5,
            annotation_text="Anomaly Threshold (Z = 2.0)",
            annotation_position="top left",
            annotation_font=dict(color="#EF4444"),
        )
        st.plotly_chart(style_plotly(fig_z, height=380), width="stretch")

    st.subheader("Top Pollution Spike Events (Z ≥ 2.0)")
    spikes = (
        hourly_f[hourly_f["is_aqi_anomaly"]]
        .sort_values("aqi_z_score", ascending=False)
        .head(25)
        [
            [
                "observed_at_utc",
                "city_name",
                "us_aqi",
                "rolling_7d_avg_aqi",
                "aqi_z_score",
                "aqi_hourly_delta",
                "pm2_5_ugm3",
                "wind_speed_kmh",
            ]
        ]
    )
    if spikes.empty:
        st.info("No hourly Z-score anomalies (Z ≥ 2.0) in the selected city/date slice.")
    else:
        st.dataframe(spikes, width="stretch", hide_index=True)


def render_warehouse_tab(
    hourly_f: pd.DataFrame,
    daily_f: pd.DataFrame,
    stats_df: pd.DataFrame,
) -> None:
    """Tab 4: Medallion lineage, Gold table stats, and CSV export."""
    st.subheader("Medallion Data Platform Architecture")
    c1, c2, c3, c4 = st.columns(4)
    stages = [
        (
            "1. Public APIs",
            "Open-Meteo Weather & Air Quality hourly endpoints (5 Indian metros, no API key).",
        ),
        (
            "2. Bronze Lake",
            "Idempotent Hive-partitioned Parquet (`city=.../date=.../data.parquet`) with retries.",
        ),
        (
            "3. Silver dbt Views",
            "MD5 surrogate keys, `QUALIFY` deduplication, rolling 24h/7d baselines & Z-scores.",
        ),
        (
            "4. Gold Star Schema",
            "Materialized `dim_city`, `dim_date`, `fct_hourly_air_quality`, and marts (25 tests).",
        ),
    ]
    for col, (title, desc) in zip([c1, c2, c3, c4], stages):
        with col:
            st.markdown(
                f"<div class='arch-card'><div class='arch-title'>{title}</div>"
                f"<div style='color:#CBD5E1;font-size:0.84rem;'>{desc}</div></div>",
                unsafe_allow_html=True,
            )

    st.subheader("Gold Warehouse Table Inventory")
    st.dataframe(stats_df, width="stretch", hide_index=True)

    st.subheader("Explore & Export Gold Data")
    dataset_choice = st.radio(
        "Select Gold Table",
        options=["mart_city_daily_summary", "fct_hourly_air_quality"],
        horizontal=True,
    )
    export_df = daily_f if dataset_choice == "mart_city_daily_summary" else hourly_f
    st.dataframe(export_df.head(500), width="stretch", hide_index=True)
    st.download_button(
        label=f"Download {dataset_choice}.csv ({len(export_df):,} rows)",
        data=export_df.to_csv(index=False).encode("utf-8"),
        file_name=f"{dataset_choice}.csv",
        mime="text/csv",
    )


def main() -> None:
    inject_custom_css()

    cities_df = cached_cities()
    hourly_df = cached_hourly()
    daily_df = cached_daily()
    stats_df = cached_stats()

    selected_cities, start_date, end_date, show_rolling, show_anomalies = render_sidebar(
        cities_df, hourly_df, stats_df
    )

    if not selected_cities:
        st.warning("Select at least one city in the sidebar to inspect air quality telemetry.")
        st.stop()

    hourly_f = hourly_df[
        hourly_df["city_name"].isin(selected_cities)
        & (hourly_df["observed_date"] >= start_date)
        & (hourly_df["observed_date"] <= end_date)
    ]
    daily_f = daily_df[
        daily_df["city_name"].isin(selected_cities)
        & (daily_df["observed_date"] >= start_date)
        & (daily_df["observed_date"] <= end_date)
    ]

    if hourly_f.empty or daily_f.empty:
        st.warning("No observations match the selected city and date range.")
        st.stop()

    st.markdown(
        f"""
        <div class="hero-banner">
            <div class="hero-title">CityPulse — Air Quality & Weather Intelligence</div>
            <div class="hero-subtitle">
                End-to-end Medallion Lakehouse telemetry built with Open-Meteo,
                Hive-partitioned Parquet, dbt Core, and DuckDB.
            </div>
            <div class="pill-row">
                <span class="pill">Warehouse: DuckDB Gold</span>
                <span class="pill">Cities: {len(selected_cities)} / {len(cities_df)}</span>
                <span class="pill">Window: {start_date} → {end_date}</span>
                <span class="pill">Observations: {len(hourly_f):,} hrs</span>
            </div>
        </div>
        """,
        unsafe_allow_html=True,
    )
    render_epa_legend()

    mean_aqi = float(hourly_f["us_aqi"].mean())
    peak_idx = hourly_f["us_aqi"].idxmax()
    peak_row = hourly_f.loc[peak_idx]
    unhealthy_hrs = int((hourly_f["us_aqi"] > 150).sum())
    unhealthy_pct = unhealthy_hrs / len(hourly_f) * 100
    anomaly_hrs = int(hourly_f["is_aqi_anomaly"].sum())
    city_means = hourly_f.groupby("city_name")["us_aqi"].mean()
    cleanest_city = str(city_means.idxmin())
    cleanest_aqi = float(city_means.min())

    k1, k2, k3, k4, k5 = st.columns(5)
    k1.metric("Mean US AQI", f"{mean_aqi:.1f}", get_aqi_category(mean_aqi), delta_color="off")
    k2.metric(
        "Peak US AQI",
        f"{int(peak_row['us_aqi'])}",
        f"{peak_row['city_name']} ({peak_row['observed_date']})",
        delta_color="off",
    )
    k3.metric(
        "Unhealthy Hours (>150)",
        f"{unhealthy_hrs:,}",
        f"{unhealthy_pct:.1f}% of hours",
        delta_color="off",
    )
    k4.metric(
        "Anomaly Hours (Z ≥ 2.0)",
        f"{anomaly_hrs:,}",
        "7-day rolling spike flag",
        delta_color="off",
    )
    k5.metric(
        "Cleanest City",
        cleanest_city,
        f"Mean AQI {cleanest_aqi:.1f}",
        delta_color="off",
    )

    tab1, tab2, tab3, tab4 = st.tabs(
        [
            "Overview & Trends",
            "Weather & Diurnal Patterns",
            "Anomaly Radar & EPA",
            "Warehouse Explorer",
        ]
    )
    with tab1:
        render_overview_tab(hourly_f, daily_f, show_rolling, show_anomalies)
    with tab2:
        render_weather_tab(hourly_f)
    with tab3:
        render_anomaly_tab(hourly_f)
    with tab4:
        render_warehouse_tab(hourly_f, daily_f, stats_df)


if __name__ == "__main__":
    main()
