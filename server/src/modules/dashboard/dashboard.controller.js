import * as dashboardService from "./dashboard.service.js";

export async function getDashboardSummary(req, res) {
    const summary = await dashboardService.getDashboardSummary(req.query);
    return res.status(200).json(summary);
}
