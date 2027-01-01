const NodeHelper = require("node_helper");

module.exports = NodeHelper.create({
    config: null,
    inverterIPs: [],

    start: function () {
        console.log("MMM-FroniusSolar5 node helper started");
    },

    stop: function () {
        if (this.fetchInterval) {
            clearInterval(this.fetchInterval);
            this.fetchInterval = null;
        }
    },

    socketNotificationReceived: function (notification, payload) {
        if (notification === "SET_CONFIG_5") {
            this.config = payload;
            this.inverterIPs = Array.isArray(this.config.InverterIPs) ? 
                this.config.InverterIPs : 
                [this.config.InverterIPs || this.config.InverterIP];
            this.startFetchingData();
        } else if (notification === "GET_FRONIUS_DATA_5") {
            if (!this.config) return;
            this.getFroniusData();
        }
    },

    startFetchingData: function () {
        if (this.fetchInterval) {
            clearInterval(this.fetchInterval);
            this.fetchInterval = null;
        }

        if (this.config && this.inverterIPs.length > 0) {
            this.getFroniusData();
            this.fetchInterval = setInterval(() => {
                this.getFroniusData();
            }, this.config.updateInterval || 60000);
        }
    },

    getFroniusData: function () {
        if (!this.config || this.inverterIPs.length === 0) return;

        this.inverterIPs.forEach(ip => {
            this.fetchInverterData(ip);
        });
    },
    
    fetchInverterData: function(ip) {
        const url = `http://${ip}/solar_api/v1/GetPowerFlowRealtimeData.fcgi`;

        fetch(url)
            .then(response => {
                if (!response.ok) {
                    throw new Error(`HTTP error for inverter ${ip}`);
                }
                return response.json();
            })
            .then(data => {
                const siteData = data?.Body?.Data?.Site || {};
                const inverters = data?.Body?.Data?.Inverters || {};
                const inverterList = Object.values(inverters);
                // Inverters without a battery may report SOC as null or 0 and must not affect the average
                const socValues = inverterList
                    .filter(inverter => inverter?.SOC !== null && inverter?.SOC !== undefined)
                    .filter(inverter => Number(inverter.SOC) !== 0 ||
                        (inverter.Battery_Mode && inverter.Battery_Mode !== "disabled"))
                    .map(inverter => Number(inverter.SOC))
                    .filter(soc => Number.isFinite(soc) && soc >= 0 && soc <= 100);
                const firstSOC = socValues.length > 0 ? socValues[0] : null;

                // AC output of all inverters behind this IP, null if not reported
                const acValues = inverterList.map(inverter => inverter?.P).filter(Number.isFinite);
                const acPower = acValues.length > 0 ? acValues.reduce((sum, p) => sum + p, 0) : null;

                // House consumption (positive): grid plus AC output. Unlike P_Load this also
                // covers inverters without their own smart meter, which report P_Load as null.
                let housePower;
                if (acPower !== null) {
                    housePower = (siteData.P_Grid || 0) + acPower;
                } else if (Number.isFinite(siteData.P_Load)) {
                    housePower = -siteData.P_Load;
                } else {
                    housePower = (siteData.P_Grid || 0) + (siteData.P_Akku || 0) + (siteData.P_PV || 0);
                }

                const result = {
                    inverterIP: ip,
                    data: {
                        P_Akku: siteData.P_Akku || 0,
                        P_Grid: siteData.P_Grid || 0,
                        P_Load: siteData.P_Load || 0,
                        P_PV: siteData.P_PV || 0,
                        P_House: housePower,
                        SOCs: socValues,
                        Inverters: firstSOC !== null ? { "1": { SOC: firstSOC } } : {},
                    }
                };

                this.sendSocketNotification("FRONIUS_DATA_5", result);
            })
            .catch(error => {
                console.error(`Error fetching data from inverter ${ip}:`, error.message);
            });
    }
});
