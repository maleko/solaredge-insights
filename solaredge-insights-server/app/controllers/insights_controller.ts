import type { HttpContext } from '@adonisjs/core/http';
import { getInsights } from '#lib/insights';
import { insightsValidator } from '#validators/insights';

export default class InsightsController {
  async show({ request, response }: HttpContext) {
    const { period } = await insightsValidator.validate(request.qs());
    return (await getInsights(period)) ?? response.notFound({ message: 'No readings are stored yet' });
  }
}
