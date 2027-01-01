/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * @module catalogue/point-of-sale
 */

import {
  Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn,
} from 'typeorm';
import Product from '../product/product';
import User from '../user/user';
import PointOfSale from './point-of-sale';

/**
 * Remembers where a product sits on the quick-buy dock of a self-service point of sale, so it is in the
 * same spot at the next visit. A product that left the dock keeps its row, so it can return to its old spot.
 * @typedef QuickBuySpot
 * @property {integer} id.required - The auto-generated id.
 * @property {PointOfSale.model} pointOfSale.required - The point of sale the dock belongs to.
 * @property {User.model} user - Whose dock it is. Null for the dock that everyone without a personal one shares.
 * @property {Product.model} product.required - The product.
 * @property {integer} spot.required - The last spot of the product, from 0 on the left.
 * @property {boolean} onDock.required - Whether the product is on the dock now.
 */
@Entity()
@Index(['userId', 'pointOfSaleId', 'productId'], { unique: true })
export default class QuickBuySpot {
  @PrimaryGeneratedColumn()
  public readonly id: number;

  @Column({ type: 'integer' })
  public pointOfSaleId: number;

  @ManyToOne(() => PointOfSale, { nullable: false })
  @JoinColumn({ name: 'pointOfSaleId' })
  public pointOfSale: PointOfSale;

  @Column({ type: 'integer', nullable: true })
  public userId: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'userId' })
  public user: User | null;

  @Column({ type: 'integer' })
  public productId: number;

  @ManyToOne(() => Product, { nullable: false })
  @JoinColumn({ name: 'productId' })
  public product: Product;

  @Column({ type: 'integer' })
  public spot: number;

  @Column()
  public onDock: boolean;
}
