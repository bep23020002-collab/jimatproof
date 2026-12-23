# Sample files

Excerpts of CU-BEMS (Pipattanasomporn et al., Scientific Data 2020), https://doi.org/10.6084/m9.figshare.11726517.v6, CC BY 4.0, from `2018Floor7.csv`, one reading a minute:

- `cu-bems-office-ac.csv`: unit z1_AC3 (the lowest running power; its power swings, so JimatProof does not judge it), six weeks from 2018-07-02, 60,480 readings.
- `cu-bems-office-ac-steady.csv`: unit z2_AC1 (a steady power, like the sample house), six weeks from 2018-07-02, 60,479 readings.

Changes made: kW x 1000 = watts, rounded to whole watts; the building's wall-clock time written with the app's fixed UTC+8 offset; rows with no value left out. `cu-bems-weather.json` is hourly outdoor weather for Bangkok from Open-Meteo (CC BY 4.0).
