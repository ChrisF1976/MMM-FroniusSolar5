Module.register("MMM-FroniusSolar5", {
    defaults: {
        title: "Fronius Solar Monitoring",
        displayTitle: false,
        locale: "",
        InverterIPs: ["192.168.178.134"],
        ShowIndividualInverters: false,
        updateInterval: 60000,
        icons: {
            P_Akku: "mdi:car-battery",
            P_Grid: "mdi:transmission-tower",
            P_Load: "mdi:home-lightbulb",
            P_PV: "mdi:solar-panel-large",
        },
        Radius: 80,
        MaxPower: 10400,
        MaxPowerPV: 10400,
        ShowText: true,
        TextMessge: [
            { over: "600", Text: "Leicht erhöhter Netzbezug.", color: "#999" },
            { over: "1000", Text: "Über 1 KW Netzbezug!", color: "#ffffff" },
            { over: "1500", Text: "Über 1,5KW Netzbezug.", color: "#eea205" },
            { over: "2500", Text: "Über 2,5KW aus dem Netz!", color: "#ec7c25" },
            { over: "5000", Text: "Auto lädt, richtig? Nächstes Mal auf Sonne warten.", color: "#cc0605" },
            { under: "-500", Text: "Sonne scheint! Mehr als 500W frei.", color: "#f8f32b" },
            { under: "-2000", Text: "Wäsche waschen! Über 2KW freie Energie!", color: "#00bb2d" },
            { under: "-4000", Text: "Auto laden! Über 4KW freie Energie!", color: "#f80000" },
        ],
    },

    start: function () {
        this.solarData = null;
        this.solarSOC = null;
        this.inverterData = {};
        console.log("[MMM-FroniusSolar5] Starting module...");
        this.sendSocketNotification("SET_CONFIG_5", this.config);
    },

    stop: function () {
        this.inverterData = {};
        this.solarData = null;
        this.solarSOC = null;
    },

    getStyles: function () {
        return ["MMM-FroniusSolar5.css"];
    },

    getScripts: function () {
        return ["https://code.iconify.design/2/2.2.1/iconify.min.js"];
    },

    socketNotificationReceived: function (notification, payload) {
        if (notification === "FRONIUS_DATA_5") {
            let socValues = Array.isArray(payload.data.SOCs)
                ? payload.data.SOCs.map(soc => Number(soc)).filter(soc => Number.isFinite(soc) && soc >= 0 && soc <= 100)
                : [];

            if (socValues.length === 0) {
                const legacySOC = payload.data.Inverters &&
                    payload.data.Inverters["1"] &&
                    Number(payload.data.Inverters["1"].SOC);
                if (Number.isFinite(legacySOC) && legacySOC >= 0 && legacySOC <= 100) {
                    socValues = [legacySOC];
                }
            }

            this.inverterData[payload.inverterIP] = {
                P_Akku: Math.round(payload.data.P_Akku || 0),
                P_Grid: Math.round(payload.data.P_Grid || 0),
                P_Load: Math.round(payload.data.P_Load || 0),
                P_PV: Math.round(payload.data.P_PV || 0),
                P_House: Math.round(payload.data.P_House || 0),
                SOCs: socValues,
                SOC: socValues.length > 0
                    ? Math.round(socValues.reduce((sum, soc) => sum + soc, 0) / socValues.length)
                    : null
            };
            this.calculateAggregatedData();
            this.updateDom(0);
        }
    },
    
    calculateAggregatedData: function() {
        let aggregated = {
            P_Akku: 0,
            P_Grid: 0,
            P_Load: 0,
            P_PV: 0,
            P_House: 0,
            SOC: 0
        };
        
        let socValues = [];
        
        for (const ip in this.inverterData) {
            const data = this.inverterData[ip];
            aggregated.P_Akku += data.P_Akku;
            aggregated.P_Grid += data.P_Grid;
            aggregated.P_Load += data.P_Load;
            aggregated.P_PV += data.P_PV;
            aggregated.P_House += data.P_House;
            socValues = socValues.concat(data.SOCs || []);
        }
        
        if (socValues.length > 0) {
            aggregated.SOC = Math.round(socValues.reduce((sum, soc) => sum + soc, 0) / socValues.length);
        } else {
            aggregated.SOC = null;
        }
        
        this.solarData = {
            P_Akku: aggregated.P_Akku,
            P_Grid: aggregated.P_Grid,
            P_Load: aggregated.P_Load,
            P_PV: aggregated.P_PV,
            P_House: aggregated.P_House
        };
        
        this.solarSOC = aggregated.SOC;
    },

    getDom: function () {
        const wrapper = document.createElement("div");
        wrapper.className = "solar5-wrapper";

        if (this.config.displayTitle) {
            const title = document.createElement("h2");
            title.className = "solar5-title";
            title.textContent = this.config.title;
            wrapper.appendChild(title);
        }

        if (!this.solarData || Object.keys(this.inverterData).length === 0) {
            const loading = document.createElement("div");
            loading.textContent = "Loading solar data...";
            wrapper.appendChild(loading);
            return wrapper;
        }

        if (this.config.ShowIndividualInverters) {
            for (const ip in this.inverterData) {
                const inverterWrapper = document.createElement("div");
                inverterWrapper.className = "inverter-wrapper";
                
                const header = document.createElement("h3");
                header.innerHTML = `Inverter: ${ip}`;
                inverterWrapper.appendChild(header);
                
                const data = this.inverterData[ip];
                const svg = this.createInverterSVG(data.P_Akku, data.P_Grid, data.P_House, data.P_PV, data.SOC);
                inverterWrapper.appendChild(svg);
                
                wrapper.appendChild(inverterWrapper);
            }
        } else {
            const svg = this.createInverterSVG(
                this.solarData.P_Akku, 
                this.solarData.P_Grid, 
                this.solarData.P_House, 
                this.solarData.P_PV, 
                this.solarSOC
            );
            wrapper.appendChild(svg);
            
            if (this.config.ShowText) {
                wrapper.appendChild(this.createTextMessage());
            }
        }

        return wrapper;
    },
    
    createInverterSVG: function(P_Akku, P_Grid, P_House, P_PV, SOC) {
        const radius = this.config.Radius || 80;
        const strokeWidth = 12;
        const svgSize = 350;
        const formatOptions = { maximumFractionDigits: 0 };
        let numberFormat;
        try {
            numberFormat = new Intl.NumberFormat(this.config.locale || undefined, formatOptions);
        } catch (error) {
            // Malformed locale tags (e.g. "de_DE") throw a RangeError
            numberFormat = new Intl.NumberFormat(undefined, formatOptions);
        }
        const formatNumber = value => numberFormat.format(value);

        const positions = {
            PV: { x: 75, y: 75 },
            Grid: { x: 225, y: 75 },
            Akku: { x: 75, y: 225 },
            House: { x: 225, y: 225 }
        };

        const gridColor = P_Grid >= 0 ? "#808080" : "#add8e6";
        const akkuColor = "#00ff00";
        const pvColor = "#ffff00";

        let houseColor;
        if (P_Akku - 100 > Math.abs(P_Grid)) {
            houseColor = "#a3c49f";
        } else if (P_Grid > 150) {
            houseColor = "#808080";
        } else if (P_House > 0) {
            houseColor = "#00ff00";
        } else {
            houseColor = "#1f84ff";
        }

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("width", svgSize);
        svg.setAttribute("height", svgSize);
        svg.setAttribute("viewBox", "0 -20 300 350");
        svg.style.margin = "auto";

        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        defs.innerHTML = `
            <filter id="glow">
                <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blurred" />
                <feMerge>
                    <feMergeNode in="blurred" />
                    <feMergeNode in="SourceGraphic" />
                </feMerge>
            </filter>
        `;
        svg.appendChild(defs);

        const createLine = (x1, y1, x2, y2, color) => {
            const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
            line.setAttribute("x1", x1);
            line.setAttribute("y1", y1);
            line.setAttribute("x2", x2);
            line.setAttribute("y2", y2);
            line.setAttribute("stroke", color);
            line.setAttribute("stroke-width", "4");
            line.setAttribute("class", "flow-lines");
            return line;
        };

        if (P_Akku < -10 && P_PV > 0 ) {
            svg.appendChild(createLine(positions.PV.x, positions.PV.y + radius, positions.Akku.x, positions.Akku.y - radius, "#ffff00"));
        }
        if (P_PV > 10) {
            svg.appendChild(createLine(positions.PV.x + (radius * 0.7071), positions.PV.y + (radius * 0.7071), positions.House.x - (radius * 0.7071), positions.House.y - (radius * 0.7071), "#ffff00"));
        }
        if (P_Grid > 10) {
            svg.appendChild(createLine(positions.Grid.x, positions.Grid.y + radius, positions.House.x, positions.House.y - radius, "#808080"));
        }
        if (P_Akku > 10) {
            svg.appendChild(createLine(positions.Akku.x + radius, positions.Akku.y, positions.House.x - radius, positions.House.y, "#00ff00"));
        }
        if (P_Grid < -10 && P_PV > Math.abs(P_Grid)) {
            svg.appendChild(createLine(positions.PV.x + radius, positions.PV.y, positions.Grid.x - radius, positions.Grid.y, "#add8e6"));
        }
        if (P_Grid < -10 && P_PV <= 0) {
            svg.appendChild(createLine(positions.Akku.x + (radius * 0.7071), positions.Akku.y - (radius * 0.7071), positions.Grid.x - (radius * 0.7071), positions.Grid.y + (radius * 0.7071), "#00ff00"));
        }
        if (P_PV <= 0 && P_Akku < -10) {
            svg.appendChild(createLine(positions.Grid.x - (radius * 0.7071), positions.Grid.y + (radius * 0.7071), positions.Akku.x + (radius * 0.7071), positions.Akku.y - (radius * 0.7071), "#808080"));
        }

        const createGauge = (x, y, mainValue, subValue, percentage, color, label, icon, labelPosition) => {
            const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
            group.setAttribute("transform", `translate(${x},${y})`);

            const bgCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            bgCircle.setAttribute("cx", 0);
            bgCircle.setAttribute("cy", 0);
            bgCircle.setAttribute("r", radius);
            bgCircle.setAttribute("stroke", "#e0e0e0");
            bgCircle.setAttribute("opacity", "1");
            bgCircle.setAttribute("stroke-width", strokeWidth);
            bgCircle.setAttribute("fill", "none");
            group.appendChild(bgCircle);

            const progressCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            progressCircle.setAttribute("cx", 0);
            progressCircle.setAttribute("cy", 0);
            progressCircle.setAttribute("r", radius);
            progressCircle.setAttribute("stroke", color);
            progressCircle.setAttribute("stroke-width", strokeWidth);
            progressCircle.setAttribute("fill", "none");
            progressCircle.setAttribute("stroke-dasharray", `${percentage * 2 * Math.PI * radius} ${2 * Math.PI * radius}`);
            progressCircle.setAttribute("transform", "rotate(-90 0 0)");
            progressCircle.setAttribute("filter", "url(#glow)");
            group.appendChild(progressCircle);

            const mainText = document.createElementNS("http://www.w3.org/2000/svg", "text");
            mainText.setAttribute("x", 0);
            mainText.setAttribute("y", 6);
            mainText.setAttribute("text-anchor", "middle");
            mainText.setAttribute("font-size", "22px");
            mainText.setAttribute("fill", "#ffffff");
            mainText.textContent = mainValue;
            group.appendChild(mainText);

            if (subValue) {
                const subText = document.createElementNS("http://www.w3.org/2000/svg", "text");
                subText.setAttribute("x", 0);
                subText.setAttribute("y", 25);
                subText.setAttribute("text-anchor", "middle");
                subText.setAttribute("font-size", "16px");
                subText.setAttribute("fill", "#ffffff");
                subText.textContent = subValue;
                group.appendChild(subText);
            }

            const labelY = labelPosition === "top" ? -(radius + 45) : radius + 15;
            const labelContainer = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
            labelContainer.setAttribute("x", -radius-20);
            labelContainer.setAttribute("y", labelY);
            labelContainer.setAttribute("text-anchor", "middle");
            labelContainer.setAttribute("width", radius * 2);
            labelContainer.setAttribute("height", labelPosition === "top" ? 60 : 40);
            labelContainer.innerHTML = `
                <div xmlns="http://www.w3.org/1999/xhtml" style="display: flex; align-items: center; justify-content: center; text-align: center; font-size: 20px; color: white;">
                    <span class="iconify" data-icon="${icon}" style="margin-right: 5px;"></span>
                    ${label}
                </div>
            `;
            // A cached icon is inserted immediately; the placeholder above is only filled asynchronously, which flashes
            const iconSvg = window.Iconify && window.Iconify.renderSVG(icon);
            if (iconSvg) {
                iconSvg.style.marginRight = "5px";
                labelContainer.querySelector(".iconify").replaceWith(iconSvg);
            }
            group.appendChild(labelContainer);

            return group;
        };

        const pvMaxPower = Number(this.config.MaxPowerPV) > 0 ? Number(this.config.MaxPowerPV) : 10400;
        const maxPower = Number(this.config.MaxPower) > 0 ? Number(this.config.MaxPower) : 10400;
        const pvPercentage = Math.max(0, Math.min((P_PV || 0) / pvMaxPower, 1));
        const gridPercentage = Math.max(0, Math.min(Math.abs(P_Grid || 0) / maxPower, 1));
        const socPercentage = Math.max(0, Math.min((SOC || 0) / 100, 1));
        const housePercentage = Math.max(0, Math.min(Math.abs(P_House || 0) / maxPower, 1));

        svg.appendChild(createGauge(positions.PV.x, positions.PV.y, `${formatNumber(P_PV || 0)} W`, null, pvPercentage, pvColor, "PV", this.config.icons.P_PV, "top"));
        svg.appendChild(createGauge(positions.Grid.x, positions.Grid.y, `${formatNumber(P_Grid || 0)} W`, null, gridPercentage, gridColor, "Grid", this.config.icons.P_Grid, "top"));
        svg.appendChild(createGauge(positions.Akku.x, positions.Akku.y, SOC === null ? "N/A" : `${formatNumber(SOC)}%`, `${formatNumber(P_Akku || 0)} W`, socPercentage, akkuColor, "Akku", this.config.icons.P_Akku, "bottom"));
        svg.appendChild(createGauge(positions.House.x, positions.House.y, `${formatNumber(P_House || 0)} W`, null, housePercentage, houseColor, "House", this.config.icons.P_Load, "bottom"));

        return svg;
    },
    
    createTextMessage: function() {
        const textMessageDiv = document.createElement("div");
        textMessageDiv.className = "text-message5";

        const messageConfig = this.config.TextMessge || [];
        let selectedMessage = null;

        for (const message of messageConfig) {
            const overThreshold = Number.parseInt(message.over !== undefined ? message.over : message.about, 10);
            const underThreshold = Number.parseInt(message.under !== undefined ? message.under : message.less, 10);
            const matchesOver = Number.isFinite(overThreshold) && this.solarData.P_Grid > overThreshold;
            const matchesUnder = Number.isFinite(underThreshold) && this.solarData.P_Grid < underThreshold;

            if (matchesOver || matchesUnder) {
                const selectedOver = selectedMessage
                    ? Number.parseInt(selectedMessage.over !== undefined ? selectedMessage.over : selectedMessage.about, 10)
                    : NaN;
                const selectedUnder = selectedMessage
                    ? Number.parseInt(selectedMessage.under !== undefined ? selectedMessage.under : selectedMessage.less, 10)
                    : NaN;

                if (
                    !selectedMessage ||
                    (matchesOver && (!Number.isFinite(selectedOver) || overThreshold > selectedOver)) ||
                    (matchesUnder && (!Number.isFinite(selectedUnder) || underThreshold < selectedUnder))
                ) {
                    selectedMessage = message;
                }
            }
        }

        if (selectedMessage) {
            textMessageDiv.innerHTML = `
                <span style="color: ${selectedMessage.color}; font-size: 18px;">
                    ${selectedMessage.Text}
                </span>
            `;
        } else {
            textMessageDiv.innerHTML = `
                <span style="color: #999; font-size: 16px;">
                    PV Anlage läuft...
                </span>
            `;
        }

        return textMessageDiv;
    }
});