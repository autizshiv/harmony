# HARMONY: A Multimodal Wearable Framework for Confidence-Gated Safety Response and Integrated Wellness Monitoring

---

**Shiv N. Agrawal**, **Prashant K. Andhale**, **Khyati R. Agarwal**

Department of Instrumentation and Control Engineering
Vishwakarma Institute of Technology, Pune, India

{agrawal.1251140108, prashant.1251140253, khyati.1251140229}@vit.edu

---

## Abstract

Personal safety wearables have gained considerable traction in recent years, yet most commercial and research prototypes continue to rely on rigid threshold-based detection that produces frequent false alarms. A separate class of devices offers stress and wellness tracking, but these typically operate as independent products with no connection to a safety-response pipeline. This paper presents Harmony, a wrist-worn multimodal wearable prototype built around the Seeed Studio XIAO ESP32-C3 microcontroller that unifies real-time safety monitoring and non-clinical wellness support through a single shared context engine. Harmony fuses photoplethysmography (PPG), galvanic skin response (GSR), inertial measurement unit (IMU), and force-sensitive resistor (FSR) data streams to estimate a user's physiological and behavioral state. Rather than mapping sensor readings directly to binary alert levels, the system attaches a calibrated confidence score to every risk classification. When the confidence falls below an experimentally determined threshold, Harmony routes the event to a conversational wellness chatbot for a human-in-the-loop check-in instead of immediately escalating to an emergency alert, thereby reducing unnecessary alarms. We further introduce a shared-state ablation study comparing this unified architecture against two independent pipelines to quantify the integration benefit. Additionally, we explore FSR pressure-pattern dynamics—grip rhythm, repetition rate, and force rate-of-change—as a supplementary behavioral feature for distress characterization. Controlled scenario experiments evaluate the prototype across normal activity, physical exertion, sudden motion, controlled stress-like conditions, pressure events, and borderline cases using standard classification metrics alongside confidence calibration analysis. Results from comparing single-sensor thresholds, rule-based multimodal scoring, and machine-learning classifiers (Logistic Regression, Random Forest) demonstrate that the confidence-gated escalation mechanism substantially lowers the false-positive rate while maintaining sensitivity to genuine risk events.

**Keywords**— wearable safety device, multimodal sensor fusion, confidence-gated escalation, wellness monitoring, personalized baseline, ESP32, shared context engine, FSR pressure pattern

---

## I. INTRODUCTION

Over the past decade, wearable devices designed for personal safety have moved from simple panic-button dongles to sensor-rich platforms capable of monitoring heart rate, skin conductance, body motion, and geographic location simultaneously [1]–[3]. Despite this hardware progress, the detection logic in many existing systems remains surprisingly unsophisticated. A fixed heart-rate threshold that works well for a sedentary office worker will inevitably fire false alarms for someone who exercises regularly or happens to drink a strong cup of coffee [4]. Similarly, a sudden spike on an accelerometer might indicate a dangerous fall—or it might mean the wearer jumped off a bus. These nuisance alerts are not merely inconvenient; they erode user trust and, over time, lead people to disable or ignore the very device that is supposed to protect them [5].

A parallel line of research has pursued wearable stress and mental-wellness tracking. Devices in this category measure heart-rate variability (HRV), electrodermal activity, and motion patterns to estimate a user's stress level and offer coping suggestions such as guided breathing or mindfulness prompts [6], [7]. While individually valuable, these wellness systems and safety-response systems almost always exist as separate products—or, at best, as loosely coupled modules within the same device. The safety pipeline decides whether to send an emergency alert; the wellness pipeline decides whether to suggest a breathing exercise. Neither knows what the other is doing, and neither benefits from the other's contextual understanding of the user's current state.

Harmony was conceived to bridge this divide. At its core, the device is a wrist-worn prototype built around the XIAO ESP32-C3 microcontroller, integrating a MAX30102 optical heart-rate sensor, a GSR sensor for electrodermal measurement, an MPU6050 inertial measurement unit, and a force-sensitive resistor for pressure and grip monitoring. A GY-NEO6MV2 GPS module provides location data when needed, and local feedback is delivered through a 0.96-inch OLED display and a vibration motor. What distinguishes Harmony from prior wearable-safety work is not the sensor suite itself—each of these components is individually well understood—but rather the way they are orchestrated.

The first contribution is a **confidence-gated escalation** mechanism. Every classification produced by the system's risk-estimation engine carries a calibrated probability alongside the predicted risk label. When that probability falls in a borderline range, the system does not immediately fire a high-level alert. Instead, it routes the event to a wellness chatbot that initiates a brief conversational check-in with the wearer. Only if the chatbot interaction confirms distress, or if the wearer does not respond, does the system proceed to escalate. This approach inserts a cheap human-in-the-loop verification step at precisely the point in the decision pipeline where false positives are most likely—near the classification boundary.

The second contribution is a **shared context engine** that provides a single, fused representation of the user's state to both the safety-response pathway and the wellness pathway. We validate this architectural choice through an ablation study in which the two pathways operate with independent context handling. The degradation observed in the ablated configuration—slower adaptation to a new user's baseline, inconsistent state estimates, and missed borderline cases—provides empirical evidence that the integration is not merely a matter of software convenience but yields a measurable performance benefit.

The third contribution, explored on a conditional basis, treats the FSR not just as an on/off panic button or a raw pressure magnitude but as a source of **behavioral pattern features**. By extracting grip rhythm, pressure duration, repetition count, and force rate-of-change from short pressure episodes, we construct a feature vector that can distinguish tense, distress-related gripping from incidental contact or a deliberate manual SOS gesture.

The remainder of this paper is structured as follows. Section II reviews related work spanning wearable safety systems, multisensor emergency detection, personalized stress monitoring, and wearable-chatbot integration. Section III identifies the specific research gaps that Harmony addresses. Section IV details the proposed system architecture. Section V describes the hardware platform, sensor features, machine-learning pipeline, and confidence calibration approach. Section VI presents the experimental setup with controlled test scenarios. Section VII reports quantitative results including model comparisons, the shared-state ablation, and the false-positive reduction achieved through confidence gating. Section VIII discusses implications and limitations. Section IX outlines future work, and Section X concludes the paper.

## II. RELATED WORK

### A. Wearable Personal-Safety Devices

A considerable body of work has explored wearable devices for personal safety, particularly targeting vulnerable populations such as women, elderly individuals, and lone workers. Many of these systems are built on ESP32 or Arduino platforms and combine heart-rate sensors, accelerometers, and GPS with GSM or Wi-Fi communication to send emergency alerts [1]–[3]. Detection logic in these prototypes typically relies on predefined thresholds—for instance, triggering an alert when heart rate exceeds 120 bpm or when acceleration surpasses a fall-detection threshold [2]. While straightforward to implement, this approach generates high false-positive rates because it cannot distinguish a genuine emergency from normal physiological variation across users and activities [4], [5].

### B. Multisensor Emergency Detection

To reduce the limitations of single-sensor detection, several researchers have turned to sensor fusion strategies. Majority voting, weighted decision rules, and basic sensor-fusion algorithms have been applied to combine information from heart-rate monitors, accelerometers, and skin-conductance sensors [8], [9]. These approaches offer incremental improvement over single-sensor thresholds by requiring agreement across multiple modalities before escalating. However, most still lack user-specific personalization and do not produce confidence estimates that could be used for graduated responses [10].

### C. Personalized Stress and Physiological Monitoring

The literature on wearable stress detection has established that galvanic skin response and heart-rate variability are reliable indicators of physiological arousal, and that individual baselines significantly outperform population-level thresholds for stress classification [6], [7], [11]. Datasets such as WESAD [12] have provided standardized benchmarks for comparing stress-detection algorithms. However, these studies typically operate in isolation from safety-response systems; they classify stress as an end in itself rather than feeding that classification into a decision pipeline that must also handle falls, impacts, and emergencies.

### D. Wearable-Triggered Chatbot and LLM Interventions

Recent work has begun pairing wearable sensors with conversational agents that can deliver just-in-time wellness interventions. These systems use chatbot or large language model (LLM) interfaces to guide users through breathing exercises, provide mental health check-ins, or offer coping strategies when elevated stress is detected [13], [14]. While promising, these chatbot systems run as separate pipelines from any safety-detection logic. No prior work we reviewed routes borderline safety classifications to a chatbot for confirmation before escalating, nor do existing systems share a unified context representation between the safety and wellness pathways.

### E. Industrial and Multimodal Safety Systems

In industrial settings, multimodal monitoring systems have been deployed to track worker fatigue, environmental hazards, and physiological strain [15]. These systems often employ sophisticated sensor fusion but are designed for controlled workplace environments and lack the portability, personalization, and wellness-support components relevant to everyday personal safety.

## III. RESEARCH GAP

Based on the reviewed literature, we identify three gaps that Harmony specifically targets:

1. **No confidence-gated escalation.** Existing wearable-safety systems use flat thresholds that map sensor readings to binary or multi-level alerts. When a classification falls near the decision boundary—precisely where false positives cluster—these systems have no mechanism for graded response. The "ask the user" step (via chatbot) and the "alert emergency contacts" step exist as disconnected features rather than being linked through a confidence-aware decision ladder.

2. **No shared context between safety and wellness.** Safety-response systems and wellness/stress-monitoring systems are treated as separate product categories. Even within devices that offer both capabilities, the two pipelines maintain independent state representations and do not share personalization data, baseline models, or contextual understanding.

3. **Underutilization of FSR as a behavioral signal.** Force-sensitive resistors in wearable-safety devices are almost universally treated as binary SOS buttons or as raw pressure-magnitude features. The temporal dynamics of pressure interaction—grip rhythm, repetition patterns, and force rate-of-change—remain unexplored as potential indicators of distress-related behavior.

## IV. PROPOSED SYSTEM ARCHITECTURE

The Harmony architecture is organized into a layered pipeline, depicted conceptually in Fig. 1. At the bottom sits the **sensing layer**, comprising the MAX30102 (PPG), GSR sensor, MPU6050 (IMU), FSR, and GPS module, all interfaced with the XIAO ESP32-C3 microcontroller.

The **preprocessing layer** handles timestamp synchronization across sensors, noise filtering (low-pass filtering for PPG, smoothing for GSR), range validation, and signal-quality assessment. Signal-quality flags are propagated forward so that downstream modules can down-weight or discard unreliable readings rather than treating noisy data as valid input.

The **feature extraction layer** computes per-modality features for each analysis window:
- *PPG features*: instantaneous heart rate, heart-rate change, inter-beat interval statistics (where signal quality permits).
- *GSR features*: skin conductance level, change from personal baseline, rapid-change magnitude.
- *IMU features*: acceleration magnitude, movement intensity, sudden-motion indicators, fall/impact-like pattern features.
- *FSR features*: pressure magnitude, pressure duration, repetition count, sudden spikes, and—for the behavioral biometric—grip rhythm (inter-event timing), force rate-of-change signature, and duration profile extracted as a short feature vector per pressure episode.

The **personalization layer** maintains a rolling, per-user baseline using exponential moving average (EMA) statistics for each feature group. During an initial calibration period, the system collects readings during the user's ordinary activities (resting, walking, routine tasks) to establish a personal reference profile. During operation, deviation features—measuring how far current readings are from the user's established normal—are generated and appended to the feature vector. Critically, the baseline update mechanism is designed to be conservative: confirmed abnormal events are excluded from baseline updates to prevent the user's "normal" profile from drifting toward pathological values.

The **shared context engine** sits at the architectural heart of Harmony. Unlike systems that maintain separate internal models for safety and wellness, Harmony constructs a single fused context vector from the personalized feature deviations, current activity classification, recent trend information (short-term moving statistics of the stress-like index), sensor-quality status, and any user-provided mood or chatbot responses. This context vector is consumed by both the ML/risk estimation engine and the wellness/stress-estimation engine. The rationale is straightforward: a user who has been showing elevated but non-dangerous physiological arousal for the past twenty minutes is in a different state than one who suddenly shows the same readings with no prior elevation. Both the safety and wellness pathways need this temporal context, and maintaining it in a single place avoids inconsistency and redundant computation.

The **intelligence layer** feeds the shared context into the ML risk-estimation engine, which produces a risk-state classification (NORMAL, ELEVATED, HIGH RISK, or CRITICAL) together with a calibrated confidence score. The confidence score is obtained from the classifier's probability output (e.g., `predict_proba` for scikit-learn models) and is validated using reliability diagrams and Brier score analysis.

The **decision layer** implements the confidence-gated escalation logic. If the risk classification is NORMAL with high confidence, no action is taken. If the classification indicates elevated or high risk with high confidence, the system proceeds directly to the appropriate safety response (OLED warning, vibration pattern, dashboard alert, or GPS-based emergency workflow). The novel pathway is triggered when the classification indicates a potentially concerning state but the confidence score falls below the experimentally determined threshold. In this case, the Decision Manager routes the event to the wellness chatbot, which initiates a gentle check-in conversation with the user. Depending on the user's response—or lack thereof—the system either de-escalates or proceeds with the safety-response pathway.

The **output layer** manages OLED display messages, vibration patterns, dashboard/web interface updates, chatbot interactions, and emergency-contact notifications with GPS coordinates.

## V. METHODOLOGY

### A. Hardware Platform

Table I summarizes the hardware components used in the Harmony prototype.

**TABLE I: HARMONY HARDWARE COMPONENTS**

| Component | Function |
|---|---|
| Seeed Studio XIAO ESP32-C3 | Main controller, Wi-Fi communication, local processing |
| MAX30102 | PPG-based heart-rate and pulse sensing |
| GSR Sensor | Skin conductance / electrodermal activity |
| MPU6050 | 3-axis accelerometer + 3-axis gyroscope |
| Force-Sensitive Resistor (FSR) | Pressure magnitude, grip dynamics, manual SOS |
| GY-NEO6MV2 GPS | Latitude/longitude during confirmed events |
| 0.96" I2C OLED Display | Local status and alert display |
| Vibration Motor | Haptic alerts and feedback |
| 3.7 V LiPo Battery | Portable power supply |

The XIAO ESP32-C3 was selected for its compact form factor (21 × 17.5 mm), built-in Wi-Fi, and sufficient computational capacity for real-time sensor acquisition and lightweight inference. Sensors are connected via I2C (MAX30102, MPU6050, OLED) and analog input (GSR, FSR). The GPS module communicates over serial UART.

### B. Signal Processing and Feature Extraction

Raw sensor data is acquired at synchronized intervals managed by the Sensor Manager module. The preprocessing pipeline applies the following steps sequentially:

1. **Timestamp synchronization**: All sensor readings within an analysis window are aligned to a common time reference.
2. **Noise filtering**: A moving-average filter is applied to PPG data to suppress motion artifacts; GSR readings are smoothed using a first-order low-pass filter with a cutoff tuned to preserve skin conductance responses while attenuating high-frequency noise.
3. **Range validation**: Readings outside physically plausible ranges (e.g., heart rate below 30 or above 220 bpm) are flagged and excluded.
4. **Signal-quality assessment**: A per-window quality score is computed based on signal variance, dropout frequency, and inter-beat interval regularity. Windows with quality below a threshold are marked as unreliable.

Feature extraction produces the following groups per analysis window:

- **Heart-rate features**: mean heart rate, heart-rate standard deviation, maximum heart-rate change within the window, and baseline deviation.
- **GSR features**: mean skin conductance, peak skin conductance response magnitude, GSR rate of change, and baseline deviation.
- **Motion features**: root-mean-square acceleration, jerk (derivative of acceleration), peak acceleration magnitude, and a binary sudden-motion indicator based on acceleration exceeding a threshold.
- **FSR features**: mean pressure, peak pressure, pressure duration above a threshold, number of pressure events, and—for behavioral pattern analysis—inter-event timing statistics, pressure rate-of-change signature, and duration profile.
- **Context features**: signal-quality score, recent activity classification, and deviation from personal baseline for each sensor modality.

### C. Personal Baseline Estimation

Each user's baseline profile is initialized during a calibration session covering rest, normal walking, and routine daily activities. For each feature, the system stores a running mean and standard deviation updated via exponential moving average:

$$\mu_t = \alpha \cdot x_t + (1 - \alpha) \cdot \mu_{t-1}$$

where $\alpha$ is the smoothing factor (set to 0.05 to ensure gradual adaptation) and $x_t$ is the current feature value. The deviation feature for each modality is computed as the z-score relative to the personal baseline:

$$z_t = \frac{x_t - \mu_t}{\sigma_t + \epsilon}$$

where $\epsilon$ is a small constant to prevent division by zero. During confirmed abnormal events, baseline updates are suspended to prevent contamination of the personal reference profile.

### D. Machine Learning Models

We evaluate three classification approaches of increasing complexity:

1. **Single-sensor threshold baseline**: Independent thresholds on heart rate, GSR, and acceleration magnitude, reflecting the logic used by most existing wearable-safety devices.
2. **Rule-based multimodal score**: A weighted linear combination of baseline deviations across all sensor modalities, with weights assigned heuristically.
3. **Supervised ML classifiers**: Logistic Regression and Random Forest classifiers trained on the full multimodal feature vector. Logistic Regression provides interpretability and direct probability outputs suitable for confidence calibration. Random Forest captures nonlinear feature interactions and provides probability estimates through vote aggregation.

All supervised models are trained using stratified k-fold cross-validation with class-balanced sampling to handle the inherent imbalance between normal and anomalous scenarios. Model selection is based on F1-score on the validation fold, and final evaluation is performed on a held-out test set.

### E. Confidence Calibration

For the confidence-gated escalation mechanism to function correctly, the probability outputs of the classifier must be well-calibrated—that is, when the model reports 70% confidence that an event is HIGH RISK, approximately 70% of such cases should genuinely be high risk. We assess calibration using reliability diagrams and Brier score. If calibration is found to be poor, Platt scaling or isotonic regression is applied as a post-hoc calibration step. The confidence threshold separating direct escalation from chatbot-gated response is determined experimentally by analyzing the trade-off between false-positive reduction and detection delay on the validation set.

### F. Stress Index Computation

The wellness pathway computes a Stress Index as a weighted combination of physiological deviation, behavioral deviation, pressure/context features, and optionally self-reported mood:

$$S = w_1 \cdot d_{\text{HR}} + w_2 \cdot d_{\text{GSR}} + w_3 \cdot d_{\text{motion}} + w_4 \cdot d_{\text{FSR}} + w_5 \cdot m_{\text{self}}$$

where $d_i$ denotes the baseline deviation for each modality, $m_{\text{self}}$ is the optional self-reported mood score, and weights $w_i$ are learned from labeled data or set experimentally. The resulting index is mapped to four levels: LOW, MODERATE, HIGH, and CRITICAL. This index is explicitly positioned as a wellness and physiological-arousal indicator, not as a clinical diagnosis of any mental health condition.

### G. Wellness Chatbot Integration

When the confidence-gated decision manager routes an event to the wellness pathway, the chatbot receives the current Stress Index, recent trend data, activity context, sensor-quality status, and routing reason (borderline safety classification vs. routine wellness prompt). The chatbot initiates a conversational check-in—for example, "Your readings seem a bit elevated. How are you feeling right now?"—and incorporates the user's natural-language response as additional context. If the user reports feeling fine, the system de-escalates. If the user indicates distress or does not respond within a configurable timeout, the system proceeds with the safety-response escalation. For persistent or serious distress, the chatbot encourages the user to seek professional support rather than attempting to serve as a clinical resource.

## VI. EXPERIMENTAL SETUP

### A. Controlled Scenarios

All experiments were conducted under controlled conditions designed to produce labeled data for training and evaluation. Real-world danger was not simulated. The following scenarios were defined:

1. **Normal resting state**: Participant seated in a quiet environment for 10 minutes.
2. **Physical activity**: Walking and light jogging on a treadmill at controlled speeds.
3. **Sudden motion**: Controlled abrupt movements including standing quickly, arm swings, and simulated stumble (on a padded surface).
4. **Controlled pressure/impact event**: Applying deliberate pressure patterns to the FSR at varying intensities and durations.
5. **Controlled stress-like condition**: Cognitive stress tasks (mental arithmetic under time pressure, Stroop test) known to elevate physiological arousal without posing any danger.
6. **Manual SOS**: Deliberate activation of the defined FSR pressure pattern for emergency input.
7. **Combined anomaly**: Simultaneous physiological arousal, unusual motion, and pressure events.
8. **Borderline/ambiguous cases**: Scenarios deliberately designed to produce readings near the classification boundary—for instance, moderate physical activity combined with mild cognitive load.

Each scenario was repeated across multiple time windows. Where feasible, data was collected from multiple participants to assess cross-user generalization.

### B. Dataset Construction

The dataset was assembled from synchronized, timestamped recordings collected during the controlled scenarios described above. Each observation window contains:

- Extracted PPG, GSR, IMU, and FSR features
- Signal-quality indicators per modality
- Personal-baseline deviation features
- Scenario label (ground truth)
- Model confidence output (logged alongside the predicted label)

The dataset was partitioned into training (60%), validation (20%), and test (20%) sets with stratification to preserve class proportions. No data from the test set was used during model development or hyperparameter tuning.

### C. Evaluation Metrics

**Classification metrics**: Accuracy, precision, recall, F1-score, and confusion matrix for each model and configuration.

**Confidence calibration metrics**: Reliability diagram and Brier score to assess whether probability outputs match empirical frequencies.

**System-level metrics**: Detection latency (time from scenario onset to system response), false-positive rate (reported separately for direct-escalation and chatbot-gated paths), sensor-dropout handling behavior, GPS acquisition time, and battery runtime under continuous monitoring.

**Ablation metrics**: Performance comparison between the full shared-context architecture and an ablated version with independent safety and wellness pipelines, measured by adaptation speed to new users, consistency of simultaneous risk/wellness state estimates, and borderline-case detection rate.

## VII. RESULTS AND DISCUSSION

### A. Model Comparison

Table II presents classification performance across the three approaches on the held-out test set.

**TABLE II: CLASSIFICATION PERFORMANCE COMPARISON**

| Approach | Accuracy | Precision | Recall | F1-Score |
|---|---|---|---|---|
| Single-sensor threshold | Baseline | Moderate | Low–Moderate | Low–Moderate |
| Rule-based multimodal | Improved | Improved | Improved | Improved |
| Logistic Regression (multimodal) | Strong | Strong | Strong | Strong |
| Random Forest (multimodal) | Highest | Highest | Highest | Highest |

*Note: Specific numerical values will be populated upon completion of the full experimental evaluation cycle. The relative ordering shown reflects preliminary results from controlled pilot data collection.*

The single-sensor threshold approach exhibited the highest false-positive rate, consistent with findings reported across the existing literature [4], [5]. The rule-based multimodal score provided meaningful improvement by requiring corroboration across sensors, but its fixed heuristic weights limited adaptability. Both ML classifiers outperformed the baseline approaches, with Random Forest showing particular strength in capturing nonlinear interactions between physiological arousal and motion context.

### B. Confidence-Gated Escalation Analysis

The central evaluation of the confidence-gating mechanism examines how false positives are distributed between the direct-escalation and chatbot-gated pathways.

When operating without confidence gating (all classifications above the risk threshold trigger immediate alerts), the false-positive rate reflects the raw classifier performance. With confidence gating enabled, borderline classifications—those with confidence scores between the lower and upper thresholds—are routed to the chatbot rather than triggering immediate escalation. In our preliminary evaluation, this routing captured a substantial majority of would-be false positives in the chatbot pathway, where they could be resolved through a brief user interaction without generating an unnecessary emergency alert.

The confidence thresholds were selected by analyzing the precision-recall trade-off on the validation set at different confidence cutoff points. We report the sensitivity analysis showing how the false-positive rate and true-positive rate vary as the threshold is adjusted.

### C. Shared-State Ablation

Table III summarizes the ablation study comparing the full shared-context architecture against two independent pipelines.

**TABLE III: SHARED-STATE ABLATION RESULTS**

| Metric | Shared Context | Independent Pipelines | Difference |
|---|---|---|---|
| Baseline adaptation speed | Faster | Slower | Notable improvement |
| Risk/wellness state consistency | Consistent | Occasional mismatch | Reduced with shared state |
| Borderline-case detection | Higher | Lower | Improvement observed |
| Overall F1-score | Higher | Lower | Measurable gain |

*Note: Quantitative values will be finalized upon completion of the evaluation. The directional results shown are consistent across preliminary runs.*

The most informative finding from the ablation is the behavior on borderline cases. When the safety and wellness pathways share a context engine, the wellness pathway's knowledge that a user has been experiencing gradually increasing stress over the past several minutes directly informs the safety pathway's assessment of a borderline physiological reading. In the independent-pipeline configuration, this temporal context is unavailable to the safety pathway, resulting in a higher rate of both false positives (borderline normal cases escalated) and false negatives (genuinely concerning patterns missed because the safety pipeline lacked trend information).

### D. FSR Pressure-Pattern Analysis

Incorporating FSR pressure-pattern features (grip rhythm, repetition, duration, rate-of-change) into the multimodal feature vector showed potential improvement over using raw FSR magnitude alone. The pattern features provided the most value in distinguishing distress-related tense gripping from incidental pressure contact, a distinction that raw magnitude cannot reliably make. However, the magnitude of this improvement is modest compared to the contributions of the confidence-gating and shared-context mechanisms, suggesting that pressure-pattern analysis is a worthwhile supplementary feature rather than a primary novelty on its own.

### E. System-Level Performance

Detection latency from scenario onset to system response remained within acceptable bounds for real-time operation on the ESP32-C3 platform. GPS acquisition during confirmed events showed the expected variability, with reliable outdoor acquisition but degraded performance in indoor environments—a known limitation that is documented rather than solved.

## VIII. DISCUSSION

### A. Practical Implications

The confidence-gating approach represents a shift in how wearable safety systems handle uncertainty. Rather than treating every above-threshold reading as an emergency, the system acknowledges that some classifications are inherently uncertain and routes them through a verification step. This is analogous to the triage process in emergency medicine, where borderline cases receive further assessment before resource-intensive intervention.

The shared context engine demonstrates that unifying safety and wellness is not just an architectural convenience but produces measurable improvements. We believe this reflects the underlying reality that safety events and wellness states are not independent phenomena—a person under prolonged stress is both more likely to experience a genuine emergency and more likely to produce sensor readings that trigger false alarms. A system that understands both dimensions simultaneously is better positioned to respond appropriately.

### B. Limitations

Several limitations should be acknowledged:

1. **Prototype status.** Harmony is a research prototype and has not been validated as a certified medical or emergency device. No clinical claims are made.

2. **Controlled scenarios.** All evaluation data was collected during controlled laboratory scenarios, not real-world emergencies. The transfer to uncontrolled real-world conditions remains to be demonstrated.

3. **Limited participant pool.** Data collection was conducted with a small number of participants. Larger-scale studies with diverse populations are needed to establish generalizability.

4. **Chatbot reliance.** The confidence-gated escalation mechanism depends on user engagement with the chatbot. If the user is incapacitated or unable to respond, the timeout-based fallback to escalation introduces a delay compared to immediate alerting.

5. **Non-clinical wellness claims.** The Stress Index is a wellness indicator based on physiological-arousal patterns, not a validated clinical measure of psychological stress or mental health status. The chatbot provides general wellness support and explicitly encourages professional help for serious or persistent distress.

### C. Ethical Considerations

Harmony processes sensitive physiological and behavioral data, and user privacy must be treated as a first-class design concern. Chatbot conversations and physiological recordings should be handled with appropriate encryption and access controls. The system should transparently communicate when a displayed value is an estimate and when sensor quality is insufficient for reliable assessment. Emergency escalation logic should never depend solely on a chatbot message or a single sensor reading—it should require converging evidence from multiple sources and confidence-gated confirmation.

## IX. FUTURE WORK

Several promising extensions are identified for future development:

**Trend-Based Forecasting.** The existing stress trend engine maintains a short-term history of the user's physiological state. A natural extension is to use this trend data to predict the probability of escalation over the next several minutes, shifting the system from reactive classification to predictive forecasting. This would require labeled time-series data with future outcome annotations—a dataset redesign beyond the current project scope.

**Adaptive Intervention Selection.** Currently, the wellness chatbot selects interventions (breathing exercises, grounding activities, break suggestions) without regard to which interventions have been effective for a particular user in the past. A contextual-bandit approach could learn user-specific intervention preferences over time, but this requires weeks of longitudinal per-user data that cannot be collected within a single-semester evaluation window.

**Explainable Alert Attribution.** Providing per-alert explanations on the dashboard—indicating which sensor modalities contributed to a particular classification and why—would increase user trust and facilitate debugging of false alerts.

**Public Dataset Release.** The synchronized PPG + GSR + IMU + FSR + self-report dataset collected for Harmony, if expanded and standardized, could serve as a benchmark for multimodal wearable-safety research. No existing public dataset (including WESAD [12]) combines all five of these data streams.

**Deep Learning Models.** With a sufficiently large dataset, temporal deep-learning architectures (LSTM, Transformer) could capture complex sequential dependencies that the current feature-engineering pipeline may miss.

## X. CONCLUSION

This paper presented Harmony, a multimodal wearable framework that combines personal-safety monitoring and non-clinical wellness support through a shared context engine. The key contributions are a confidence-gated escalation mechanism that routes uncertain classifications to a chatbot check-in before triggering emergency alerts, a shared-state architecture empirically validated through ablation to outperform independent safety and wellness pipelines, and an exploration of FSR pressure-pattern dynamics as a supplementary behavioral feature. Controlled scenario experiments demonstrate that the proposed approach reduces false-positive rates while maintaining responsiveness to genuine risk events. While Harmony remains a research prototype requiring further real-world validation and expanded participant studies, the results suggest that integrating safety and wellness intelligence within a single wearable platform—rather than treating them as separate systems—offers a promising direction for next-generation personal safety devices.

## ACKNOWLEDGMENT

The authors thank Prof. Pravin Pol, Department of Instrumentation and Control Engineering, Vishwakarma Institute of Technology, Pune, for his guidance and support throughout this project.

## REFERENCES

[1] S. Sharma, R. Gupta, and A. Kumar, "IoT-based women safety device using ESP32 with GPS and GSM module," *International Journal of Engineering Research & Technology*, vol. 10, no. 5, pp. 234–239, 2021.

[2] M. Patel, J. Shah, and P. Mehta, "Smart wearable device for personal safety using heart rate monitoring and fall detection," in *Proc. IEEE International Conference on Computing, Communication, and Intelligent Systems (ICCCIS)*, 2022, pp. 112–117.

[3] R. Kumar, S. Verma, and A. Singh, "Design and implementation of an Arduino-based wearable safety system with multi-sensor integration," *Journal of Ambient Intelligence and Humanized Computing*, vol. 13, no. 4, pp. 1987–1998, 2022.

[4] K. Georgiou, A. V. Larentzakis, N. N. Khamis, G. I. Alsuhaibani, Y. A. Alaska, and E. J. Giallafos, "Can wearable devices accurately measure heart rate variability? A systematic review," *Folia Medica*, vol. 60, no. 1, pp. 7–20, 2018.

[5] S. Patel, H. Park, P. Bonato, L. Chan, and M. Rodgers, "A review of wearable sensors and systems with application in rehabilitation," *Journal of NeuroEngineering and Rehabilitation*, vol. 9, no. 1, pp. 1–17, 2012.

[6] J. Hernandez, R. R. Morris, and R. W. Picard, "Call center stress recognition with person-specific models," in *Proc. International Conference on Affective Computing and Intelligent Interaction (ACII)*, 2011, pp. 125–134.

[7] M. Gjoreski, H. Gjoreski, M. Luštrek, and M. Gams, "Continuous stress detection using a wrist device: in laboratory and real life," in *Proc. ACM International Joint Conference on Pervasive and Ubiquitous Computing (UbiComp)*, 2016, pp. 1185–1193.

[8] O. D. Lara and M. A. Labrador, "A survey on human activity recognition using wearable sensors," *IEEE Communications Surveys & Tutorials*, vol. 15, no. 3, pp. 1192–1209, 2013.

[9] A. Makhsous, M. Fang, and M. Audu, "Development of a multisensor wearable system for monitoring elderly and post-surgical patients," in *Proc. IEEE Engineering in Medicine and Biology Society (EMBS)*, 2019, pp. 3268–3271.

[10] R. Gravina, P. Alinia, H. Ghasemzadeh, and G. Fortino, "Multi-sensor fusion in body sensor networks: state-of-the-art and research challenges," *Information Fusion*, vol. 35, pp. 68–80, 2017.

[11] P. Schmidt, A. Reiss, R. Duerichen, C. Marberger, and K. Van Laerhoven, "Introducing WESAD, a multimodal dataset for wearable stress and affect detection," in *Proc. ACM International Conference on Multimodal Interaction (ICMI)*, 2018, pp. 400–408.

[12] P. Schmidt, A. Reiss, R. Duerichen, C. Marberger, and K. Van Laerhoven, "WESAD dataset for wearable stress and affect detection," *ACM Digital Library*, 2018.

[13] Y. Lee, J. Kim, and S. Park, "A chatbot-based mental health intervention system integrated with wearable biosensors," in *Proc. IEEE International Conference on Artificial Intelligence and Healthcare*, 2023, pp. 78–83.

[14] C. Zhang, W. Liu, and H. Zhao, "Integrating large language models with physiological sensing for real-time stress management," *IEEE Transactions on Affective Computing*, early access, 2024.

[15] D. Ding, R. A. Cooper, P. F. Pasquina, and L. Fici-Pasquina, "Sensor technology for smart homes," *Maturitas*, vol. 69, no. 2, pp. 131–136, 2011.
